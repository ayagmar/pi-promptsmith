import { clearTimeout, setTimeout } from "node:timers";
import {
  type Api,
  type AssistantMessage,
  type Context,
  contentText,
  getSupportedThinkingLevels,
  type Model,
  type ModelsSimpleStreamOptions,
  type ThinkingLevel,
} from "@earendil-works/pi-ai";
import {
  BorderedLoader,
  type ExtensionAPI,
  type ExtensionContext,
  type ModelRegistry,
} from "@earendil-works/pi-coding-agent";
import { ENHANCER_MAX_OUTPUT_TOKENS, ENHANCER_REASONING_HEADROOM_TOKENS } from "./constants.js";
import { buildPromptContext } from "./context.js";
import { resolveTargetFamily } from "./model-routing.js";
import { resolveEnhancerModel } from "./model-selection.js";
import {
  buildSentinelReminder,
  describeInvalidModelOutputReason,
  isInvalidModelOutputError,
  type PromptsmithInvalidModelOutputError,
  parseEnhancedPrompt,
} from "./parser.js";
import { type DraftCommandSplit, splitDraftCommand } from "./slash-command.js";
import { type PromptsmithRuntimeState } from "./state.js";
import { buildStrategyRequest } from "./strategies/shared.js";
import {
  type EnhancementPreparation,
  type EnhancementRetry,
  type PromptsmithEnhancementAttempt,
  type PromptsmithSettings,
} from "./types.js";
import {
  detectRuntimeSupport,
  ensureEnhancementEnabled,
  requireNonEmptyDraft,
} from "./validation.js";

export type CompleteOptions = ModelsSimpleStreamOptions;

export type CompleteFn = (
  model: Model<Api>,
  context: Context,
  options?: CompleteOptions
) => Promise<AssistantMessage>;

/**
 * Default enhancer transport: pi's model registry resolves auth per request
 * (API keys, OAuth refresh, models.json headers, base URLs) and routes virtual
 * models to a physical one. Provider failures resolve with stopReason "error".
 */
export function createModelRegistryCompleteFn(
  modelRegistry: Pick<ModelRegistry, "streamSimple">
): CompleteFn {
  return (model, context, options) => modelRegistry.streamSimple(model, context, options).result();
}

export interface EnhancementServices {
  completeFn: CompleteFn;
  exec: ExtensionAPI["exec"];
  sendUserMessage: ExtensionAPI["sendUserMessage"];
  getCommands: ExtensionAPI["getCommands"];
  refreshStatus: (ctx: ExtensionContext) => void;
  enhancementTimeoutMs?: number;
  runCancellableTask: (
    ctx: ExtensionContext,
    message: string,
    task: (signal: AbortSignal) => Promise<string | null>
  ) => Promise<string | null>;
}

/**
 * How a run ended, decided once: the attempt to record and what to do with the editor.
 * "ready" carries the reviewed text, which has not been applied yet.
 */
type EnhancementResult =
  | { kind: "ready"; finalText: string; attempt: PromptsmithEnhancementAttempt }
  | { kind: "cancelled"; notice: string; attempt: PromptsmithEnhancementAttempt }
  | { kind: "failed"; error: unknown; attempt: PromptsmithEnhancementAttempt };

/** A failure whose status-line summary differs from its full message. */
class EnhancementFailure extends Error {
  constructor(
    message: string,
    readonly summary: string
  ) {
    super(message);
    this.name = "EnhancementFailure";
  }
}

export async function enhanceEditorDraft(
  ctx: ExtensionContext,
  runtime: PromptsmithRuntimeState,
  services: EnhancementServices
): Promise<void> {
  const support = detectRuntimeSupport(ctx);
  if (!support.interactiveTui) {
    throw new Error(support.reason);
  }

  const settings = runtime.getSettings();
  ensureEnhancementEnabled(settings);

  // Pi expands paste markers here, as it does when the prompt is submitted.
  const draft = ctx.ui.getEditorText();
  requireNonEmptyDraft(draft);
  const split = splitDraftCommand(draft, services.getCommands());
  if (split.kind === "refused") {
    throw new Error(`Promptsmith does not rewrite /${split.name}: ${split.reason}.`);
  }
  if (split.kind === "command-arguments" && !split.body.trim()) {
    throw new Error(`Add the request after /${split.command.name} for Promptsmith to enhance.`);
  }

  if (!runtime.tryStartEnhancement()) {
    throw new Error("Promptsmith is already enhancing the editor draft.");
  }

  try {
    services.refreshStatus(ctx);
    const result = await runEnhancement(ctx, runtime, settings, draft, split, services);
    if (result.kind !== "ready") {
      runtime.rememberEnhancementAttempt(result.attempt);
      restoreEditorDraft(ctx, draft);
      if (result.kind === "failed") {
        throw result.error;
      }
      ctx.ui.notify(result.notice, "info");
      return;
    }

    let applied: { sent: boolean; error?: string };
    try {
      applied = await applyEnhancedPrompt(ctx, settings, result.finalText, services);
    } catch (error) {
      runtime.rememberEnhancementAttempt(failedAttempt(result.attempt, error));
      restoreEditorDraft(ctx, draft);
      throw error;
    }
    runtime.rememberEnhancementAttempt(result.attempt);
    runtime.undo.store(draft);
    ctx.ui.notify(buildSuccessMessage(result.attempt.retry, applied.sent), "info");
    if (applied.error) {
      ctx.ui.notify(applied.error, "warning");
    }
  } finally {
    runtime.finishEnhancement();
    services.refreshStatus(ctx);
  }
}

async function runEnhancement(
  ctx: ExtensionContext,
  runtime: PromptsmithRuntimeState,
  settings: PromptsmithSettings,
  draft: string,
  split: DraftCommandSplit,
  services: EnhancementServices
): Promise<EnhancementResult> {
  let preparation: EnhancementPreparation | undefined;
  let retry: EnhancementRetry = "none";
  const attempt = (outcome: PromptsmithEnhancementAttempt["outcome"]) =>
    buildEnhancementAttempt(preparation, retry, outcome);

  try {
    const prepared = await prepareEnhancement(ctx, settings, draft, split, services);
    preparation = prepared;
    runtime.rememberDraftResolution({
      intent: prepared.promptContext.intent,
      effectiveRewriteMode: prepared.promptContext.effectiveRewriteMode,
    });

    const enhanced = await services.runCancellableTask(
      ctx,
      `Promptsmith enhancing for ${prepared.resolvedTargetFamily.family} (${prepared.promptContext.effectiveRewriteMode})...`,
      (signal) =>
        generateEnhancedPrompt(
          prepared,
          services.completeFn,
          signal,
          services.enhancementTimeoutMs ?? settings.enhancementTimeoutMs,
          (next) => {
            retry = next;
          }
        )
    );
    if (enhanced === null) {
      return {
        kind: "cancelled",
        notice: "Promptsmith enhancement cancelled.",
        attempt: attempt("cancelled"),
      };
    }

    const withCommand =
      split.kind === "command-arguments" ? `${split.prefix}${enhanced}` : enhanced;
    const finalText = settings.previewBeforeReplace
      ? await previewEnhancedPrompt(ctx, withCommand)
      : withCommand;
    if (finalText === undefined) {
      return {
        kind: "cancelled",
        notice: "Promptsmith preview cancelled. Editor left unchanged.",
        attempt: attempt("cancelled"),
      };
    }

    return { kind: "ready", finalText, attempt: attempt("success") };
  } catch (error) {
    return { kind: "failed", error, attempt: failedAttempt(attempt("failed"), error) };
  }
}

function failedAttempt(
  attempt: PromptsmithEnhancementAttempt,
  error: unknown
): PromptsmithEnhancementAttempt {
  return {
    ...attempt,
    outcome: "failed",
    detail:
      error instanceof EnhancementFailure
        ? error.summary
        : error instanceof Error
          ? error.message
          : String(error),
  };
}

async function prepareEnhancement(
  ctx: ExtensionContext,
  settings: PromptsmithSettings,
  draft: string,
  split: DraftCommandSplit,
  services: Pick<EnhancementServices, "exec">
): Promise<EnhancementPreparation> {
  const resolvedTargetFamily = resolveTargetFamily(settings, ctx.model);
  const enhancerModel = resolveEnhancerModel(
    settings,
    resolvedTargetFamily.family,
    ctx.model,
    ctx.modelRegistry
  );
  const promptContext = await buildPromptContext({
    ctx,
    ...(split.kind === "command-arguments"
      ? { draft: split.body, slashCommand: split.command }
      : { draft }),
    settings,
    activeModel: ctx.model,
    targetFamily: resolvedTargetFamily.family,
    enhancerModel: enhancerModel.model,
    exec: (command, args) => services.exec(command, args, { cwd: ctx.cwd }),
  });
  const request = buildStrategyRequest(promptContext);

  return {
    resolvedTargetFamily,
    enhancerModel,
    promptContext,
    request,
  };
}

export async function runEnhancementWithLoader(
  ctx: ExtensionContext,
  message: string,
  task: (signal: AbortSignal) => Promise<string | null>
): Promise<string | null> {
  let taskError: Error | undefined;

  return ctx.ui
    .custom<string | null>((tui, theme, _keybindings, done) => {
      const loader = new BorderedLoader(tui, theme, message, { cancellable: true });
      loader.onAbort = () => done(null);

      void task(loader.signal)
        .then((result) => {
          if (!loader.signal.aborted) {
            done(result);
          }
        })
        .catch((error: unknown) => {
          if (loader.signal.aborted) {
            done(null);
            return;
          }

          taskError = error instanceof Error ? error : new Error("Promptsmith enhancement failed.");
          done(null);
        });

      return loader;
    })
    .then((result) => {
      if (taskError !== undefined) {
        throw taskError;
      }
      return result;
    });
}

async function generateEnhancedPrompt(
  preparation: EnhancementPreparation,
  completeFn: CompleteFn,
  signal: AbortSignal,
  timeoutMs: number,
  onRetry: (retry: Exclude<EnhancementRetry, "none">) => void
): Promise<string | null> {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
  const requestSignal = AbortSignal.any([signal, timeoutController.signal]);

  try {
    const primaryResponse = await runCompletion(
      completeFn,
      preparation,
      preparation.request,
      requestSignal,
      signal,
      timeoutController.signal,
      timeoutMs
    );
    if (primaryResponse === null) {
      return null;
    }

    try {
      return parseEnhancedResponse(primaryResponse);
    } catch (error) {
      if (!isInvalidModelOutputError(error)) {
        throw error;
      }

      onRetry("retried");

      const retryResponse = await runCompletion(
        completeFn,
        preparation,
        buildRetryRequest(preparation.request),
        requestSignal,
        signal,
        timeoutController.signal,
        timeoutMs
      );
      if (retryResponse === null) {
        return null;
      }

      try {
        const parsed = parseEnhancedResponse(retryResponse);
        onRetry("recovered");
        return parsed;
      } catch (retryError) {
        if (!isInvalidModelOutputError(retryError)) {
          throw retryError;
        }

        throw new EnhancementFailure(
          buildInvalidModelOutputFailureMessage(
            preparation.enhancerModel.label,
            error,
            primaryResponse,
            retryError,
            retryResponse,
            primaryResponse.stopReason === "length" || retryResponse.stopReason === "length"
              ? getOutputTokenLimit(preparation.enhancerModel.model)
              : undefined
          ),
          buildInvalidModelOutputFailureSummary(error, retryError)
        );
      }
    }
  } catch (error) {
    if (signal.aborted) {
      return null;
    }
    if (timeoutController.signal.aborted) {
      throw createTimeoutError(timeoutMs);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function runCompletion(
  completeFn: CompleteFn,
  preparation: EnhancementPreparation,
  request: Context,
  requestSignal: AbortSignal,
  signal: AbortSignal,
  timeoutSignal: AbortSignal,
  timeoutMs: number
): Promise<AssistantMessage | null> {
  const response = await Promise.race<AssistantMessage | null>([
    completeFn(
      preparation.enhancerModel.model,
      request,
      buildCompletionOptions(preparation, requestSignal)
    ),
    waitForAbort(signal, null),
    waitForTimeout(timeoutSignal, timeoutMs),
  ]);

  if (response === null) {
    return null;
  }

  if (response.stopReason === "aborted") {
    if (signal.aborted) {
      return null;
    }
    if (timeoutSignal.aborted) {
      throw createTimeoutError(timeoutMs);
    }
    return null;
  }

  if (response.stopReason === "error") {
    throw createCompletionStopReasonError(preparation.enhancerModel.label, response);
  }

  return response;
}

function buildCompletionOptions(
  preparation: EnhancementPreparation,
  requestSignal: AbortSignal
): CompleteOptions {
  const model = preparation.enhancerModel.model;
  const reasoning = getRequiredReasoningLevel(model);
  return {
    signal: requestSignal,
    maxTokens: getOutputTokenLimit(model),
    ...(reasoning ? { reasoning } : {}),
  };
}

/**
 * Without a reasoning option pi-ai turns thinking off. Some models cannot turn it
 * off, so the provider's default effort applies and, on OpenAI-style APIs, its
 * reasoning tokens use up the output budget. Ask those models for their lowest level.
 */
function getRequiredReasoningLevel(model: Model<Api>): ThinkingLevel | undefined {
  const lowest = getSupportedThinkingLevels(model)[0];
  return lowest === undefined || lowest === "off" ? undefined : lowest;
}

function getOutputTokenLimit(model: Model<Api>): number {
  const limit = getRequiredReasoningLevel(model)
    ? ENHANCER_MAX_OUTPUT_TOKENS + ENHANCER_REASONING_HEADROOM_TOKENS
    : ENHANCER_MAX_OUTPUT_TOKENS;
  // Virtual models (pi 1.0 routers) may not declare a limit and report 0.
  return model.maxTokens > 0 ? Math.min(model.maxTokens, limit) : limit;
}

function buildRetryRequest(request: Context): Context {
  const messages = request.messages.slice();
  const lastMessage = messages.at(-1);

  if (lastMessage) {
    const nextContent = Array.isArray(lastMessage.content)
      ? lastMessage.content.map((part) =>
          part.type === "text"
            ? {
                ...part,
                text: `${part.text}\n\nIMPORTANT: Reply with exactly one sentinel block and no surrounding commentary.`,
              }
            : part
        )
      : lastMessage.content;

    messages[messages.length - 1] = {
      ...lastMessage,
      content: nextContent,
    } as (typeof messages)[number];
  }

  return {
    ...request,
    systemPrompt: `${request.systemPrompt}\n${buildSentinelReminder()} Do not add markdown fences, explanations, or any text before or after the sentinel block.`,
    messages,
  };
}

function buildEnhancementAttempt(
  preparation: EnhancementPreparation | undefined,
  retry: EnhancementRetry,
  outcome: PromptsmithEnhancementAttempt["outcome"]
): PromptsmithEnhancementAttempt {
  return {
    outcome,
    ...(preparation
      ? {
          enhancerModel: {
            provider: preparation.enhancerModel.model.provider,
            id: preparation.enhancerModel.model.id,
          },
        }
      : {}),
    retry,
  };
}

function buildSuccessMessage(retry: EnhancementRetry, autoSent: boolean): string {
  const action = autoSent
    ? "enhanced and submitted the refined prompt"
    : "enhanced the current draft";

  return retry === "recovered"
    ? `Promptsmith ${action} after retrying the model output format once.`
    : `Promptsmith ${action}.`;
}

/** Auto-sends the reviewed text, or puts it in the editor when it is not sent. */
async function applyEnhancedPrompt(
  ctx: ExtensionContext,
  settings: PromptsmithSettings,
  finalText: string,
  services: Pick<EnhancementServices, "sendUserMessage" | "getCommands">
): Promise<{ sent: boolean; error?: string }> {
  const result = await sendEnhancedPromptIfConfigured(ctx, settings, finalText, services);
  if (!result.sent) {
    ctx.ui.setEditorText(finalText);
  }
  return result;
}

async function sendEnhancedPromptIfConfigured(
  ctx: ExtensionContext,
  settings: PromptsmithSettings,
  finalText: string,
  services: Pick<EnhancementServices, "sendUserMessage" | "getCommands">
): Promise<{ sent: boolean; error?: string }> {
  if (!settings.autoSendEnhancedPrompt) {
    return { sent: false };
  }

  if (!finalText.trim()) {
    return {
      sent: false,
      error: "Promptsmith left the refined prompt in the editor because the final prompt is empty.",
    };
  }

  // pi.sendUserMessage() returns void and reports a rejected send only as an
  // extension error, after the editor has been cleared. Check what pi's prompt()
  // requires up front so the refined prompt is not lost.
  const blocker = await findAutoSendBlocker(ctx);
  if (blocker) {
    return {
      sent: false,
      error: `Promptsmith left the refined prompt in the editor because ${blocker}`,
    };
  }

  // Extension-sent messages skip command expansion unless asked, which would hand the
  // model a literal "/skill:name". Expansion also runs extension commands, so it is
  // only enabled when the final (possibly edited) text leads with a skill or template.
  // pi's own editor trims what it submits; command expansion needs the leading "/".
  const submitted = finalText.trim();
  const finalSplit = splitDraftCommand(submitted, services.getCommands());
  if (finalSplit.kind === "refused") {
    // Sent without expansion pi would hand the model the literal command;
    // with it, the edited arguments could run an extension command.
    return {
      sent: false,
      error: `Promptsmith left the refined prompt in the editor because it now starts with /${finalSplit.name}; submit it yourself.`,
    };
  }
  const expandPromptTemplates = finalSplit.kind === "command-arguments";
  try {
    services.sendUserMessage(submitted, {
      expandPromptTemplates,
      // pi reads deliverAs only when a run is active, including one that starts
      // while pi prepares this prompt, so it is always passed.
      deliverAs: settings.autoSendBusyBehavior,
    });
  } catch (error) {
    // Defensive: pi reports send failures asynchronously, but a synchronous throw
    // must still leave the refined prompt in the editor.
    return {
      sent: false,
      error: `Promptsmith refined the draft, but auto-send failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  ctx.ui.setEditorText("");
  return { sent: true };
}

async function findAutoSendBlocker(ctx: ExtensionContext): Promise<string | undefined> {
  const model = ctx.model;
  if (!model) {
    return "no Pi model is selected to send it to.";
  }

  const busy = findBusyBlocker(ctx);
  if (busy) {
    return busy;
  }

  // While an agent run is active the prompt is queued before pi checks auth.
  if (!ctx.isIdle() || ctx.modelRegistry.hasConfiguredAuth(model)) {
    return undefined;
  }

  // pi also accepts auth that is only resolved at request time, so only refuse
  // when resolving it fails too.
  const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
  return auth.ok
    ? // Compaction may have started while the credentials resolved.
      findBusyBlocker(ctx)
    : `${model.provider}/${model.id} has no usable credentials: ${auth.error}`;
}

/**
 * Busy without an agent run is compaction, a branch summary, or a pause between
 * runs. pi rejects prompts during the first two and the extension API cannot
 * tell them apart, so the prompt is left for the user.
 */
function findBusyBlocker(ctx: ExtensionContext): string | undefined {
  return !ctx.isIdle() && ctx.signal === undefined
    ? "pi is busy with work it may not queue a prompt behind, such as compaction; submit it when pi is ready."
    : undefined;
}

function createCompletionStopReasonError(
  enhancerModelLabel: string,
  response: AssistantMessage
): Error {
  const providerError = response.errorMessage?.trim();
  return new Error(
    [
      `Promptsmith enhancer model ${enhancerModelLabel} request failed before returning an enhanced prompt.`,
      providerError ? `Provider error: ${providerError}` : "Provider error: no details returned.",
      "Try /promptsmith status to inspect the current enhancer configuration or switch enhancer models.",
    ].join("\n")
  );
}

function buildInvalidModelOutputFailureSummary(
  primaryError: PromptsmithInvalidModelOutputError,
  retryError: PromptsmithInvalidModelOutputError
): string {
  return `primary: ${describeInvalidModelOutputReason(primaryError.reason)}; retry: ${describeInvalidModelOutputReason(retryError.reason)}`;
}

function buildInvalidModelOutputFailureMessage(
  enhancerModelLabel: string,
  primaryError: PromptsmithInvalidModelOutputError,
  primaryResponse: AssistantMessage,
  retryError: PromptsmithInvalidModelOutputError,
  retryResponse: AssistantMessage,
  outputLimitHit: number | undefined
): string {
  return [
    `Promptsmith enhancer model ${enhancerModelLabel} returned invalid output twice.`,
    `Primary failure: ${describeInvalidModelOutputReason(primaryError.reason)}.`,
    `Retry failure: ${describeInvalidModelOutputReason(retryError.reason)}.`,
    ...(outputLimitHit !== undefined
      ? [`The response stopped at the ${outputLimitHit}-token output limit (stop reason: length).`]
      : []),
    `Expected exactly one sentinel block: ${buildSentinelReminder()}`,
    `Primary response preview: ${formatResponsePreview(primaryResponse)}`,
    `Retry response preview: ${formatResponsePreview(retryResponse)}`,
    "Try /promptsmith status to inspect the current enhancer configuration or switch to a more format-reliable enhancer model.",
  ].join("\n");
}

function formatResponsePreview(response: AssistantMessage, maxLength = 220): string {
  const normalized = extractTextResponse(response).replace(/\s+/g, " ").trim();
  const notes = [
    ...(response.stopReason !== "stop" ? [`stop reason: ${response.stopReason}`] : []),
    ...(!normalized && extractThinkingResponse(response) ? ["thinking only"] : []),
  ];
  const suffix = notes.length > 0 ? ` (${notes.join("; ")})` : "";
  if (!normalized) {
    return `<empty response>${suffix}`;
  }

  const preview =
    normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 1)}…`;
  return `${preview}${suffix}`;
}

/**
 * When the loader closes, pi's ctx.ui.custom() puts the editor's collapsed text
 * back with setText(), which empties the editor's paste registry: a pasted block
 * is left behind as literal "[paste #1 +40 lines]" text and its content is gone.
 * Put the expanded draft back so a cancelled or failed run loses nothing.
 */
function restoreEditorDraft(ctx: ExtensionContext, draft: string): void {
  if (ctx.ui.getEditorText() !== draft) {
    ctx.ui.setEditorText(draft);
  }
}

async function previewEnhancedPrompt(
  ctx: ExtensionContext,
  enhancedPrompt: string
): Promise<string | undefined> {
  return ctx.ui.editor("Review enhanced prompt", enhancedPrompt);
}

/**
 * Some reasoning models served through OpenAI-compatible gateways put the whole
 * answer in the reasoning channel and return no text. Accept the thinking only
 * when it is exactly one sentinel block, so draft attempts never leak through.
 */
function parseEnhancedResponse(response: AssistantMessage): string {
  const text = extractTextResponse(response);
  try {
    return parseEnhancedPrompt(text);
  } catch (error) {
    // A reply cut off (length) or waiting on a tool (toolUse) may hold a draft answer.
    const thinking =
      text || response.stopReason !== "stop" ? "" : extractThinkingResponse(response);
    if (!thinking || !isInvalidModelOutputError(error)) {
      throw error;
    }
    try {
      return parseEnhancedPrompt(thinking);
    } catch {
      // The model returned no text; report that rather than how its reasoning was shaped.
      throw error;
    }
  }
}

function extractTextResponse(response: AssistantMessage): string {
  return contentText(response.content).trim();
}

function extractThinkingResponse(response: AssistantMessage): string {
  return response.content
    .flatMap((part) => (part.type === "thinking" && part.redacted !== true ? [part.thinking] : []))
    .join("\n")
    .trim();
}

function waitForAbort<T>(signal: AbortSignal, value: T): Promise<T> {
  if (signal.aborted) {
    return Promise.resolve(value);
  }

  return new Promise<T>((resolve) => {
    signal.addEventListener("abort", () => resolve(value), { once: true });
  });
}

function waitForTimeout(signal: AbortSignal, timeoutMs: number): Promise<never> {
  if (signal.aborted) {
    return Promise.reject(createTimeoutError(timeoutMs));
  }

  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(createTimeoutError(timeoutMs)), { once: true });
  });
}

function createTimeoutError(timeoutMs: number): Error {
  const seconds = Math.floor(timeoutMs / 1_000);
  return new Error(
    `Promptsmith enhancement timed out after ${seconds} seconds. Try again or choose a faster enhancer model.`
  );
}

export function buildEnhancerModeLabel(
  settings: PromptsmithSettings,
  activeModel: Model<Api> | undefined
): string {
  switch (settings.enhancerModelMode) {
    case "active":
      return activeModel
        ? `active (${activeModel.provider}/${activeModel.id})`
        : "active (no model)";
    case "fixed":
      return settings.fixedEnhancerModel
        ? `${settings.fixedEnhancerModel.provider}/${settings.fixedEnhancerModel.id}`
        : "fixed (unconfigured)";
    case "family-linked": {
      const { gpt, claude, gemini } = settings.familyEnhancerModels ?? {};
      return `family-linked (${[
        gpt ? `${gpt.provider}/${gpt.id}` : "gpt:unset",
        claude ? `${claude.provider}/${claude.id}` : "claude:unset",
        ...(gemini ? [`${gemini.provider}/${gemini.id}`] : []),
      ].join("; ")})`;
    }
  }
}
