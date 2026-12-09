import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { type ModelRegistry, type SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import {
  getPromptsmithArgumentCompletions,
  handlePromptsmithCommand,
  parsePromptsmithCommand,
} from "../src/commands.js";
import { createModelRegistryCompleteFn } from "../src/enhance.js";
import { handlePromptsmithShortcut } from "../src/shortcut.js";
import { openSettingsUi } from "../src/ui/settings.js";
import {
  createAssistantEntry,
  createAssistantResponse,
  createCommandContext,
  createCompleteResponse,
  createMockPi,
  createModel,
  createRunTaskStub,
  createRuntimeState,
  createUserEntry,
} from "./helpers.js";

void test("parsePromptsmithCommand splits command name and args", () => {
  assert.deepEqual(parsePromptsmithCommand("map set openai/gpt-5 claude"), {
    name: "map",
    args: ["set", "openai/gpt-5", "claude"],
  });
  assert.deepEqual(parsePromptsmithCommand("  "), { name: "", args: [] });
});

void test("argument completions expose reset-settings", () => {
  assert.deepEqual(getPromptsmithArgumentCompletions("reset-s"), [
    { value: "reset-settings", label: "reset-settings" },
  ]);
});

void test("promptsmith command enhances the current editor draft", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "fix this prompt" });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
  assert.match(ctx.uiState.notifications.map((entry) => entry.message).join("\n"), /enhanced/i);
});

void test("promptsmith command leaves request auth to the model registry", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const model = createModel();
  const ctx = createCommandContext({ model, allModels: [model], editorText: "fix this prompt" });
  let requestModel: unknown;
  let requestOptions: Record<string, unknown> | undefined;

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, (completionModel, _context, options) => {
      requestModel = completionModel;
      requestOptions = options ? { ...options } : undefined;
      return Promise.resolve(createCompleteResponse("Enhanced prompt"));
    })
  );

  assert.equal(requestModel, model);
  assert.ok(requestOptions?.signal instanceof AbortSignal);
  assert.equal(requestOptions?.maxTokens, 1_200);
  assert.equal(requestOptions?.reasoning, undefined);
  assert.equal(requestOptions?.apiKey, undefined);
  assert.equal(requestOptions?.headers, undefined);
});

void test("virtual enhancer models without declared limits can enhance drafts", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const model = createModel({
    provider: "router",
    id: "auto",
    api: "pi-virtual",
    baseUrl: "",
    contextWindow: 0,
    maxTokens: 0,
  });
  const ctx = createCommandContext({ model, allModels: [model], editorText: "fix this prompt" });
  let requestOptions: Record<string, unknown> | undefined;

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, (_model, _context, options) => {
      requestOptions = options ? { ...options } : undefined;
      return Promise.resolve(createCompleteResponse("Enhanced prompt"));
    })
  );

  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
  assert.equal(requestOptions?.maxTokens, 1_200);
});

void test("models that cannot turn thinking off get their lowest level and room to reason", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const model = createModel({
    provider: "github-copilot",
    id: "gpt-5.5",
    thinkingLevelMap: { off: null, minimal: null },
  });
  const ctx = createCommandContext({ model, allModels: [model], editorText: "fix this prompt" });
  const requests: Record<string, unknown>[] = [];

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, (_model, _context, options) => {
      requests.push({ ...options });
      return Promise.resolve({
        ...createAssistantResponse(""),
        stopReason: "length" as const,
      });
    })
  );

  assert.equal(requests[0]?.reasoning, "low");
  assert.equal(requests[0]?.maxTokens, 1_200 + 4_096);
  assert.match(
    ctx.uiState.notifications.at(-1)?.message ?? "",
    /stopped at the 5296-token output limit/
  );
});

void test("provider errors are reported without a format retry", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });
  let callCount = 0;

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => {
      callCount += 1;
      return Promise.resolve({
        ...createAssistantResponse(""),
        content: [],
        stopReason: "error" as const,
        errorMessage: "Provider is not configured: openai",
      });
    })
  );

  const message = ctx.uiState.notifications.at(-1)?.message ?? "";
  assert.equal(callCount, 1);
  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(message, /request failed before returning an enhanced prompt/i);
  assert.match(message, /provider error: provider is not configured: openai/i);
  assert.doesNotMatch(message, /missing sentinel block/i);
  assert.equal(runtime.getLastEnhancementAttempt()?.outcome, "failed");
});

void test("invalid output that hits the output limit says so", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () =>
      Promise.resolve({
        ...createAssistantResponse("<promptsmith-enhanced-prompt>cut off mid"),
        stopReason: "length" as const,
      })
    )
  );

  const message = ctx.uiState.notifications.at(-1)?.message ?? "";
  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(message, /returned invalid output twice/i);
  assert.match(message, /1200-token output limit \(stop reason: length\)/i);
});

void test("the default enhancer transport calls modelRegistry.streamSimple", async () => {
  const model = createModel();
  const response = createCompleteResponse("Enhanced prompt");
  const signal = new AbortController().signal;
  const calls: unknown[][] = [];
  const completeFn = createModelRegistryCompleteFn({
    streamSimple: ((...args: unknown[]) => {
      calls.push(args);
      return { result: () => Promise.resolve(response) };
    }) as unknown as ModelRegistry["streamSimple"],
  });

  const context = { systemPrompt: "system", messages: [] };
  const result = await completeFn(model, context, { signal, maxTokens: 10 });

  assert.equal(result, response);
  assert.deepEqual(calls, [[model, context, { signal, maxTokens: 10 }]]);
});

void test("rpc mode reports that editor actions need the TUI instead of opening settings", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ mode: "rpc", model: createModel(), editorText: "" });
  let completions = 0;
  const services = createServices(harness, () => {
    completions += 1;
    return Promise.resolve(createCompleteResponse("unused"));
  });

  await handlePromptsmithCommand("", ctx, runtime, services);
  await handlePromptsmithCommand("settings", ctx, runtime, services);

  const notifications = ctx.uiState.notifications;
  assert.equal(completions, 0);
  assert.equal(ctx.uiState.customTitles.length, 0);
  assert.equal(notifications.length, 2);
  for (const notification of notifications) {
    assert.equal(notification.type, "error");
    assert.match(notification.message, /require pi interactive mode/i);
  }
});

void test("json mode keeps command output off stdout", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ hasUI: false, mode: "json", model: createModel() });
  const stdout: unknown[] = [];
  const stderr: unknown[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => {
    stdout.push(args);
  };
  console.error = (...args: unknown[]) => {
    stderr.push(args);
  };

  try {
    await handlePromptsmithCommand(
      "status",
      ctx,
      runtime,
      createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
    );
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }

  assert.equal(stdout.length, 0);
  assert.equal(stderr.length, 1);
  assert.match(String((stderr[0] as unknown[])[0]), /active model: openai\/gpt-5/);
});

void test("empty editor opens settings instead of failing", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "",
    nextSelectValue: "done",
  });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.deepEqual(ctx.uiState.customTitles, ["Promptsmith settings"]);
  assert.match(ctx.uiState.notifications.at(0)?.message ?? "", /opening promptsmith settings/i);
});

void test("shortcut with empty editor opens settings", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "",
    nextSelectValue: "done",
  });

  await handlePromptsmithShortcut(
    ctx,
    runtime,
    createShortcutServices(harness, ctx, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.deepEqual(ctx.uiState.selectTitles, ["Promptsmith settings"]);
});

void test("configured shortcut still enhances when invoked through the custom editor path", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "rough draft",
  });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    shortcutKey: "ctrl+alt+p",
  });

  await handlePromptsmithShortcut(
    ctx,
    runtime,
    createShortcutServices(harness, ctx, () =>
      Promise.resolve(createCompleteResponse("Sharper prompt"))
    )
  );

  assert.equal(ctx.uiState.editorText, "Sharper prompt");
});

void test("literal paste-marker text is enhanced as written, without reading the clipboard", async () => {
  const runtime = createRuntimeState();
  const draft = "Explain why Pi shows [paste #1 +12 lines] in the editor";
  const ctx = createCommandContext({ model: createModel(), editorText: draft });

  let requestText = "";
  const execCalls: string[] = [];
  await handlePromptsmithShortcut(ctx, runtime, {
    completeFn: (_model, context) => {
      const userMessage = context.messages[0];
      if (userMessage?.role === "user" && Array.isArray(userMessage.content)) {
        const textPart = userMessage.content.find(
          (part): part is { type: "text"; text: string } => part.type === "text"
        );
        requestText = textPart?.text ?? "";
      }
      return Promise.resolve(createCompleteResponse("Enhanced prompt"));
    },
    exec: (command) => {
      execCalls.push(command);
      return Promise.resolve({
        stdout: "unrelated clipboard",
        stderr: "",
        code: 0,
        killed: false,
        truncated: false,
      });
    },
    sendUserMessage: () => undefined,
    getCommands: () => [],
    refreshStatus: () => undefined,
    runCancellableTask: (_ctx, _message, task) => task(new AbortController().signal),
    openSettings: () => Promise.resolve(),
  });

  assert.match(requestText, /\[paste #1 \+12 lines\]/);
  assert.doesNotMatch(requestText, /unrelated clipboard/);
  assert.deepEqual(execCalls, []);
  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
});

void test("a leading skill or prompt-template command is kept and only its arguments are enhanced", async () => {
  const dir = mkdtempSync(join(tmpdir(), "promptsmith-templates-"));
  const template = (name: string, content: string) => {
    const path = join(dir, `${name}.md`);
    writeFileSync(path, content);
    return {
      name,
      source: "prompt" as const,
      sourceInfo: { path } as SlashCommandInfo["sourceInfo"],
    };
  };
  const harness = createMockPi({
    otherCommands: [
      { name: "skill:review", source: "skill", description: "Review code for bugs" },
      template(
        "fixit",
        '---\ndescription: "Unlike $1 templates, takes free text"\n---\nFix this: $ARGUMENTS'
      ),
      template("compare", "Compare $1 with $2"),
      // pi runs an extension command before a template of the same name.
      template("promptsmith", "$ARGUMENTS"),
    ],
  });
  harness.pi.registerCommand("promptsmith", { handler: () => Promise.resolve() });

  const enhance = async (draft: string, autoSend = false) => {
    const ctx = createCommandContext({ model: createModel(), editorText: draft });
    const runtime = createRuntimeState();
    runtime.replaceSettings({ ...runtime.getSettings(), autoSendEnhancedPrompt: autoSend });
    let requestText: string | undefined;
    await handlePromptsmithCommand(
      "",
      ctx,
      runtime,
      createServices(harness, (_model, context) => {
        const userMessage = context.messages[0];
        requestText =
          userMessage?.role === "user" && Array.isArray(userMessage.content)
            ? userMessage.content.map((part) => (part.type === "text" ? part.text : "")).join("")
            : "";
        return Promise.resolve(createCompleteResponse("Enhanced prompt"));
      })
    );
    const editorDraft = /<editor_draft>\n([\s\S]*?)\n<\/editor_draft>/.exec(requestText ?? "")?.[1];
    return { ctx, requestText, editorDraft };
  };

  for (const [draft, expected, args] of [
    ["/skill:review check the auth flow", "/skill:review Enhanced prompt", "check the auth flow"],
    ["/fixit\nthe login page crashes", "/fixit\nEnhanced prompt", "the login page crashes"],
    // pi trims the submitted text, so leading whitespace still invokes the command.
    ["  /skill:review check it", "  /skill:review Enhanced prompt", "check it"],
  ] as const) {
    const { ctx, requestText, editorDraft } = await enhance(draft);
    assert.equal(ctx.uiState.editorText, expected, draft);
    assert.equal(editorDraft, args, draft);
    assert.match(requestText ?? "", /<slash_command>/);
  }

  // Extension commands parse their arguments in code, positional templates read them by
  // position, and a bare command has nothing to enhance.
  for (const draft of [
    "/promptsmith mode plain",
    "\n/promptsmith timeout 30",
    "/compare src/old.ts src/new.ts",
    "/skill:review   ",
    "/skill:review\n",
    "/promptsmith\t",
  ]) {
    const { ctx, requestText } = await enhance(draft);
    assert.equal(requestText, undefined, draft);
    assert.equal(ctx.uiState.editorText, draft);
    assert.match(
      ctx.uiState.notifications.at(-1)?.message ?? "",
      /\/(promptsmith|compare|skill:review)/
    );
  }

  // A path is not a command.
  assert.equal((await enhance("/tmp fills up, fix it")).ctx.uiState.editorText, "Enhanced prompt");

  // Auto-send asks pi to expand the kept command; extension-sent text is not expanded by default.
  harness.userMessages.length = 0;
  await enhance("/skill:review check the auth flow", true);
  await enhance("\n  /fixit the login page crashes", true);
  assert.deepEqual(harness.userMessages, [
    { content: "/skill:review Enhanced prompt", options: { expandPromptTemplates: true } },
    { content: "/fixit Enhanced prompt", options: { expandPromptTemplates: true } },
  ]);
});

void test("settings ui shows clearer labels and the footer status toggle", async () => {
  const runtime = createRuntimeState();
  const ctx = createCommandContext({ model: createModel(), nextSelectValue: "done" });

  await openSettingsUi(ctx, runtime, { refreshStatus: () => undefined });

  const firstMenu = ctx.uiState.customOptionsHistory[0] ?? [];
  assert.ok(firstMenu.some((option) => /Prompt enhancement · On/i.test(option)));
  assert.ok(firstMenu.some((option) => /Keyboard shortcut · On · Alt\+P/i.test(option)));
  assert.ok(firstMenu.some((option) => /Footer status bar · Off/i.test(option)));
  assert.ok(firstMenu.some((option) => /Auto-send refined prompt · Off/i.test(option)));
  assert.ok(!firstMenu.some((option) => /Auto-send while busy · Steer/i.test(option)));
  assert.ok(firstMenu.some((option) => /Rewrite mode · Auto/i.test(option)));

  const initialRender = ctx.uiState.customRenderHistory[0]?.join("\n") ?? "";
  assert.match(initialRender, /Master switch for \/promptsmith and the keyboard shortcut/i);
});

void test("settings ui shows the busy auto-send row only when auto-send is on", async () => {
  const runtime = createRuntimeState();
  runtime.replaceSettings({ ...runtime.getSettings(), autoSendEnhancedPrompt: true });
  const ctx = createCommandContext({ model: createModel(), nextSelectValue: "done" });

  await openSettingsUi(ctx, runtime, { refreshStatus: () => undefined });

  const firstMenu = ctx.uiState.customOptionsHistory[0] ?? [];
  assert.ok(firstMenu.some((option) => /Auto-send refined prompt · On/i.test(option)));
  assert.ok(firstMenu.some((option) => /Auto-send while busy · Steer/i.test(option)));
});

void test("default enhancement skips recent conversation context for speed", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "short prompt",
    entries: [createUserEntry("older user"), createAssistantEntry("older assistant")],
  });

  let requestText = "";
  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, (_model, context) => {
      const userMessage = context.messages[0];
      if (userMessage?.role === "user" && Array.isArray(userMessage.content)) {
        const textPart = userMessage.content.find(
          (part): part is { type: "text"; text: string } => part.type === "text"
        );
        requestText = textPart?.text ?? "";
      }
      return Promise.resolve(createCompleteResponse("Enhanced prompt"));
    })
  );

  assert.doesNotMatch(requestText, /<recent_conversation>/);
});

void test("preview mode uses the review editor before replacing text", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
    editorResponse: "Reviewed prompt",
  });

  runtime.replaceSettings({ ...runtime.getSettings(), previewBeforeReplace: true });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "Reviewed prompt");
  assert.equal(runtime.getLastEnhancementAttempt()?.outcome, "success");
});

void test("preview cancellation records a cancelled enhancement attempt", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
  });

  runtime.replaceSettings({ ...runtime.getSettings(), previewBeforeReplace: true });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "draft");
  assert.equal(runtime.getLastEnhancementAttempt()?.outcome, "cancelled");
});

void test("auto-send submits the enhanced prompt and clears the editor", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
  });

  runtime.replaceSettings({ ...runtime.getSettings(), autoSendEnhancedPrompt: true });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "");
  assert.deepEqual(harness.userMessages, [
    { content: "Enhanced prompt", options: { expandPromptTemplates: false } },
  ]);
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /enhanced and submitted/i);
});

void test("auto-send uses the reviewed prompt when preview mode is on", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
    editorResponse: "Reviewed prompt",
  });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    previewBeforeReplace: true,
    autoSendEnhancedPrompt: true,
  });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "");
  assert.deepEqual(harness.userMessages, [
    { content: "Reviewed prompt", options: { expandPromptTemplates: false } },
  ]);
});

void test("auto-send uses follow-up delivery when configured and Pi is busy", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
  });
  Object.assign(ctx, { isIdle: () => false });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    autoSendEnhancedPrompt: true,
    autoSendBusyBehavior: "followUp",
  });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "");
  assert.deepEqual(harness.userMessages, [
    {
      content: "Enhanced prompt",
      options: { expandPromptTemplates: false, deliverAs: "followUp" },
    },
  ]);
});

void test("auto-send leaves an empty reviewed prompt in the editor", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
    editorResponse: "   ",
  });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    previewBeforeReplace: true,
    autoSendEnhancedPrompt: true,
  });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "   ");
  assert.deepEqual(harness.userMessages, []);
  assert.match(
    ctx.uiState.notifications.map((entry) => entry.message).join("\n"),
    /final prompt is empty/i
  );
});

void test("auto-send keeps the refined prompt when no Pi model is selected", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const enhancer = createModel({ provider: "anthropic", id: "claude-haiku" });
  const ctx = createCommandContext({ editorText: "draft", allModels: [enhancer] });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    autoSendEnhancedPrompt: true,
    enhancerModelMode: "fixed",
    fixedEnhancerModel: { provider: "anthropic", id: "claude-haiku" },
  });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
  assert.deepEqual(harness.userMessages, []);
  assert.match(ctx.uiState.notifications.at(-2)?.message ?? "", /enhanced the current draft/i);
  assert.deepEqual(ctx.uiState.notifications.at(-1), {
    message:
      "Promptsmith left the refined prompt in the editor because no Pi model is selected to send it to.",
    type: "warning",
  });
});

void test("auto-send keeps the refined prompt when the active model has no credentials", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "draft" });
  Object.assign(ctx.modelRegistry, {
    hasConfiguredAuth: () => false,
    getApiKeyAndHeaders: () =>
      Promise.resolve({ ok: false, error: 'No API key found for "openai"' }),
  });

  runtime.replaceSettings({ ...runtime.getSettings(), autoSendEnhancedPrompt: true });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
  assert.deepEqual(harness.userMessages, []);
  assert.match(
    ctx.uiState.notifications.at(-1)?.message ?? "",
    /left the refined prompt in the editor because openai\/gpt-5 has no usable credentials: No API key found/
  );
});

void test("auto-send still submits when credentials only resolve at request time", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "draft" });
  Object.assign(ctx.modelRegistry, { hasConfiguredAuth: () => false });

  runtime.replaceSettings({ ...runtime.getSettings(), autoSendEnhancedPrompt: true });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt")))
  );

  assert.equal(ctx.uiState.editorText, "");
  assert.deepEqual(harness.userMessages, [
    { content: "Enhanced prompt", options: { expandPromptTemplates: false } },
  ]);
});

void test("cancelled enhancement leaves the editor unchanged", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  await handlePromptsmithCommand("", ctx, runtime, {
    ...createServices(harness, () => Promise.resolve(createCompleteResponse("unused"))),
    runCancellableTask: () => Promise.resolve(null),
  });

  assert.equal(ctx.uiState.editorText, "original draft");
});

void test("failed enhancement leaves the editor unchanged", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  await handlePromptsmithCommand("", ctx, runtime, {
    ...createServices(harness, () => Promise.resolve(createCompleteResponse("unused"))),
    runCancellableTask: () => Promise.reject(new Error("bad output")),
  });

  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /bad output/);
});

// pi's ctx.ui.custom() closes by restoring the editor's collapsed text, which
// drops the paste registry and leaves the marker behind as literal text.
const PASTED_DRAFT = "Summarize this log:\nline 1\nline 2\nline 3";
const COLLAPSED_DRAFT = "Summarize this log:\n[paste #1 +3 lines]";

for (const scenario of [
  {
    name: "cancelled",
    settings: {},
    result: (): Promise<string | null> => Promise.resolve(null),
  },
  {
    name: "failed",
    settings: {},
    result: (): Promise<string | null> => Promise.reject(new Error("bad output")),
  },
  {
    name: "preview-cancelled",
    settings: { previewBeforeReplace: true },
    result: (): Promise<string | null> => Promise.resolve("Enhanced prompt"),
  },
]) {
  void test(`${scenario.name} enhancement puts back pasted text the loader collapsed`, async () => {
    const runtime = createRuntimeState();
    const harness = createMockPi();
    const ctx = createCommandContext({ model: createModel(), editorText: PASTED_DRAFT });
    runtime.replaceSettings({ ...runtime.getSettings(), ...scenario.settings });

    await handlePromptsmithCommand("", ctx, runtime, {
      ...createServices(harness, () => Promise.resolve(createCompleteResponse("unused"))),
      runCancellableTask: () => {
        ctx.uiState.editorText = COLLAPSED_DRAFT;
        return scenario.result();
      },
    });

    assert.equal(ctx.uiState.editorText, PASTED_DRAFT);
  });
}

void test("invalid model output errors include model-specific diagnostics", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(
      harness,
      (() => {
        let callCount = 0;
        return () => {
          callCount += 1;
          return Promise.resolve(
            callCount === 1
              ? createAssistantResponse("Sure — here is the rewrite")
              : createAssistantResponse(
                  "<promptsmith-enhanced-prompt>usable</promptsmith-enhanced-prompt> extra note"
                )
          );
        };
      })()
    )
  );

  const message = ctx.uiState.notifications.at(-1)?.message ?? "";
  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(message, /enhancer model active \(openai\/gpt-5\) returned invalid output twice/i);
  assert.match(message, /primary failure: missing sentinel block/i);
  assert.match(message, /retry failure: unexpected text outside the sentinel block/i);
  assert.match(message, /primary response preview: sure — here is the rewrite/i);
  assert.match(message, /retry response preview:/i);
  assert.match(message, /try \/promptsmith status/i);
});

void test("thinking-only sentinel responses can still enhance the draft", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () =>
      Promise.resolve({
        ...createAssistantResponse(""),
        content: [
          {
            type: "thinking" as const,
            thinking:
              "<promptsmith-enhanced-prompt>Recovered from thinking-only content</promptsmith-enhanced-prompt>",
          },
        ],
      })
    )
  );

  assert.equal(ctx.uiState.editorText, "Recovered from thinking-only content");
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /enhanced the current draft/i);
});

void test("tool-call responses are retried once and report their stop reason", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });
  let callCount = 0;

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => {
      callCount += 1;
      return Promise.resolve({
        ...createAssistantResponse(""),
        content: [
          {
            type: "thinking" as const,
            // A well-formed block in reasoning is not an answer while a tool call is pending.
            thinking: "<promptsmith-enhanced-prompt>First candidate</promptsmith-enhanced-prompt>",
          },
          {
            type: "toolCall" as const,
            id: "call_1",
            name: "read",
            arguments: { path: "README.md" },
          },
        ],
        stopReason: "toolUse" as const,
      });
    })
  );

  const message = ctx.uiState.notifications.at(-1)?.message ?? "";
  assert.equal(callCount, 2);
  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(message, /<empty response> \(stop reason: toolUse; thinking only\)/);
});

void test("provider stop errors are reported instead of sentinel failures", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });
  let callCount = 0;

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(harness, () => {
      callCount += 1;
      return Promise.resolve({
        ...createAssistantResponse(""),
        content: [],
        stopReason: "error" as const,
        errorMessage: "OpenRouter error: model is unavailable",
      });
    })
  );

  const message = ctx.uiState.notifications.at(-1)?.message ?? "";
  assert.equal(callCount, 1);
  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(message, /request failed before returning an enhanced prompt/i);
  assert.match(message, /openrouter error: model is unavailable/i);
  assert.doesNotMatch(message, /missing sentinel block/i);
});

void test("hung enhancement times out and leaves the editor unchanged", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "original draft" });

  runtime.replaceSettings({ ...runtime.getSettings(), enhancementTimeoutMs: 5 });

  await handlePromptsmithCommand(
    "",
    ctx,
    runtime,
    createServices(
      harness,
      (_model, _context, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true }
          );
        })
    )
  );

  assert.equal(ctx.uiState.editorText, "original draft");
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /timed out/i);
});

void test("mode command updates rewrite mode to execution-contract", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "mode execution-contract",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().rewriteMode, "execution-contract");
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /execution-contract/);
});

void test("mode command updates rewrite mode to plain", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "mode plain",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().rewriteMode, "plain");
});

void test("mode command updates rewrite mode to auto", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  runtime.replaceSettings({ ...runtime.getSettings(), rewriteMode: "plain" });

  await handlePromptsmithCommand(
    "mode auto",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().rewriteMode, "auto");
});

void test("mode command rejects invalid values clearly", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "mode noisy",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().rewriteMode, "auto");
  assert.match(
    ctx.uiState.notifications.at(-1)?.message ?? "",
    /mode auto\|plain\|execution-contract/i
  );
});

void test("enhancer-model active clears stale fixed and family-linked config", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    enhancerModelMode: "family-linked",
    fixedEnhancerModel: { provider: "openai", id: "gpt-5" },
    familyEnhancerModels: {
      gpt: { provider: "openai", id: "gpt-5" },
      claude: { provider: "anthropic", id: "claude-3-5-sonnet" },
    },
  });

  await handlePromptsmithCommand(
    "enhancer-model active",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().enhancerModelMode, "active");
  assert.equal(runtime.getSettings().fixedEnhancerModel, undefined);
  assert.equal(runtime.getSettings().familyEnhancerModels, undefined);
});

void test("enhancer-model fixed clears stale family-linked config", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    enhancerModelMode: "family-linked",
    familyEnhancerModels: {
      gpt: { provider: "openai", id: "gpt-5" },
      claude: { provider: "anthropic", id: "claude-3-5-sonnet" },
    },
  });

  await handlePromptsmithCommand(
    "enhancer-model fixed openai/gpt-5",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().enhancerModelMode, "fixed");
  assert.deepEqual(runtime.getSettings().fixedEnhancerModel, { provider: "openai", id: "gpt-5" });
  assert.equal(runtime.getSettings().familyEnhancerModels, undefined);
});

void test("status-bar command updates the saved footer status setting", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "status-bar on",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().statusBarEnabled, true);
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /status bar setting updated/i);
});

void test("auto-send command updates the saved send-after-refine setting", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "auto-send on",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().autoSendEnhancedPrompt, true);
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /auto-send setting updated/i);
});

void test("auto-send-when-busy command updates the busy delivery behavior", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "auto-send-when-busy follow-up",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().autoSendBusyBehavior, "followUp");
  assert.match(
    ctx.uiState.notifications.at(-1)?.message ?? "",
    /auto-send while busy now uses follow-up/i
  );
});

void test("timeout command updates the saved project setting", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "timeout 12",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().enhancementTimeoutMs, 12_000);
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /12 seconds/);
});

void test("timeout command rejects values outside the supported range", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  await handlePromptsmithCommand(
    "timeout 4",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().enhancementTimeoutMs, 45_000);
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /timeout <seconds> \(5-300\)/i);
});

void test("undo restores the previous draft after successful enhancement", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "first draft" });
  const services = createServices(harness, () =>
    Promise.resolve(createCompleteResponse("second draft"))
  );

  await handlePromptsmithCommand("", ctx, runtime, services);
  assert.equal(ctx.uiState.editorText, "second draft");

  await handlePromptsmithCommand("undo", ctx, runtime, services);
  assert.equal(ctx.uiState.editorText, "first draft");
});

void test("second enhancement request while busy is rejected", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "draft" });

  let resolveFirst: ((value: string | null) => void) | undefined;
  const firstTask = new Promise<string | null>((resolve) => {
    resolveFirst = resolve;
  });

  const services = {
    ...createServices(harness, () => Promise.resolve(createCompleteResponse("unused"))),
    runCancellableTask: () => firstTask,
  };

  const firstPromise = handlePromptsmithCommand("", ctx, runtime, services);
  await Promise.resolve();
  await handlePromptsmithCommand("", ctx, runtime, services);
  resolveFirst?.("done");
  await firstPromise;

  assert.match(
    ctx.uiState.notifications.map((entry) => entry.message).join("\n"),
    /already enhancing/
  );
});

void test("theme enumeration alone does not block enhancement", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({
    model: createModel(),
    editorText: "draft",
    themeCount: 0,
  });

  await handlePromptsmithCommand("", ctx, runtime, {
    ...createServices(harness, () => Promise.resolve(createCompleteResponse("Enhanced prompt"))),
    runCancellableTask: createRunTaskStub("__RUN_TASK__"),
  });

  assert.equal(ctx.uiState.editorText, "Enhanced prompt");
  assert.doesNotMatch(
    ctx.uiState.notifications.map((entry) => entry.message).join("\n"),
    /RPC mode/
  );
});

void test("reset-settings restores default settings", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel() });

  runtime.replaceSettings({
    ...runtime.getSettings(),
    rewriteMode: "plain",
    statusBarEnabled: true,
    enhancementTimeoutMs: 12_000,
  });

  await handlePromptsmithCommand(
    "reset-settings",
    ctx,
    runtime,
    createServices(harness, () => Promise.resolve(createCompleteResponse("unused")))
  );

  assert.equal(runtime.getSettings().rewriteMode, "auto");
  assert.equal(runtime.getSettings().statusBarEnabled, false);
  assert.equal(runtime.getSettings().enhancementTimeoutMs, 45_000);
});

void test("shortcut starts enhancement without waiting for a timer tick", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "draft" });

  const originalSetTimeout = globalThis.setTimeout;
  let scheduledTimeouts = 0;
  globalThis.setTimeout = ((
    callback: (...args: unknown[]) => void,
    delay?: number,
    ...args: unknown[]
  ) => {
    scheduledTimeouts += 1;
    return originalSetTimeout(callback, delay, ...args);
  }) as typeof globalThis.setTimeout;

  try {
    await handlePromptsmithShortcut(
      ctx,
      runtime,
      createShortcutServices(harness, ctx, () =>
        Promise.resolve(createCompleteResponse("Enhanced"))
      )
    );
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }

  assert.equal(scheduledTimeouts, 0);
  assert.equal(ctx.uiState.editorText, "Enhanced");
});

void test("shortcut respects enabled and shortcutEnabled settings", async () => {
  const runtime = createRuntimeState();
  const harness = createMockPi();
  const ctx = createCommandContext({ model: createModel(), editorText: "draft" });

  runtime.replaceSettings({ ...runtime.getSettings(), enabled: false });
  await handlePromptsmithShortcut(
    ctx,
    runtime,
    createShortcutServices(harness, ctx, () => Promise.resolve(createCompleteResponse("unused")))
  );
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /disabled/);

  runtime.replaceSettings({ ...runtime.getSettings(), enabled: true, shortcutEnabled: false });
  await handlePromptsmithShortcut(
    ctx,
    runtime,
    createShortcutServices(harness, ctx, () => Promise.resolve(createCompleteResponse("unused")))
  );
  assert.match(ctx.uiState.notifications.at(-1)?.message ?? "", /shortcut is disabled/i);
});

function createServices(
  harness: ReturnType<typeof createMockPi>,
  completeFn: Parameters<typeof handlePromptsmithCommand>[3]["completeFn"],
  overrides: Partial<Parameters<typeof handlePromptsmithCommand>[3]> = {}
): Parameters<typeof handlePromptsmithCommand>[3] {
  return {
    completeFn,
    exec: harness.pi.exec.bind(harness.pi),
    sendUserMessage: harness.pi.sendUserMessage.bind(harness.pi),
    getCommands: harness.pi.getCommands.bind(harness.pi),
    refreshStatus: () => undefined,
    runCancellableTask: (_ctx, _message, task) => task(new AbortController().signal),
    ...overrides,
  };
}

function createShortcutServices(
  harness: ReturnType<typeof createMockPi>,
  ctx: ReturnType<typeof createCommandContext>,
  completeFn: Parameters<typeof handlePromptsmithShortcut>[2]["completeFn"]
): Parameters<typeof handlePromptsmithShortcut>[2] {
  return {
    completeFn,
    exec: harness.pi.exec.bind(harness.pi),
    sendUserMessage: harness.pi.sendUserMessage.bind(harness.pi),
    getCommands: harness.pi.getCommands.bind(harness.pi),
    refreshStatus: () => undefined,
    runCancellableTask: (_ctx, _message, task) => task(new AbortController().signal),
    openSettings: () => ctx.ui.select("Promptsmith settings", ["Done"]).then(() => undefined),
  };
}
