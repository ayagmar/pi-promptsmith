import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_ENHANCEMENT_TIMEOUT_MS,
  DEFAULT_SETTINGS,
  MAX_ENHANCEMENT_TIMEOUT_MS,
  MIN_ENHANCEMENT_TIMEOUT_MS,
} from "./constants.js";
import { normalize } from "./model-routing.js";
import { findDefaultShortcutReservedAction } from "./pi-keybindings.js";
import { validateShortcutKey } from "./shortcut-key.js";
import {
  type ExactModelOverride,
  type FamilyEnhancerModels,
  type FamilyOverride,
  isPromptsmithFamily,
  type ModelRef,
  type PromptsmithDraftResolution,
  type PromptsmithEnhancementAttempt,
  type PromptsmithFamily,
  type PromptsmithSettings,
} from "./types.js";
import { UndoManager } from "./undo.js";

/**
 * What Promptsmith reads from the machine. Only the extension entry point builds it
 * from the real host (createHost); everything else, tests included, is handed one.
 */
export interface PromptsmithHost {
  /** Where settings are saved: pi's agent directory. */
  settingsPath: string;
  /** Where 0.4.0 and earlier saved them; read only while settingsPath has no file. */
  legacySettingsPath?: string;
  /** The reserved pi action bound to Alt+P, if any. Called at most once. */
  resolveDefaultShortcutReservedAction: () => string | undefined;
}

export function createHost(): PromptsmithHost {
  return {
    ...resolveSettingsPaths(getAgentDir(), homedir()),
    resolveDefaultShortcutReservedAction: () => findDefaultShortcutReservedAction(),
  };
}

// getAgentDir() honors PI_CODING_AGENT_DIR; it is ~/.pi/agent by default. Up to 0.4.0,
// settings always lived in ~/.pi/agent, even with PI_CODING_AGENT_DIR set.
export function resolveSettingsPaths(
  agentDir: string,
  home: string
): Pick<PromptsmithHost, "settingsPath" | "legacySettingsPath"> {
  const settingsPath = join(agentDir, "promptsmith-settings.json");
  const legacySettingsPath = join(home, ".pi", "agent", "promptsmith-settings.json");
  return resolve(legacySettingsPath) === resolve(settingsPath)
    ? { settingsPath }
    : { settingsPath, legacySettingsPath };
}

export class PromptsmithRuntimeState {
  private settings: PromptsmithSettings = cloneSettings(DEFAULT_SETTINGS);
  private busy = false;
  private lastDraftResolution: PromptsmithDraftResolution | undefined;
  private lastEnhancementAttempt: PromptsmithEnhancementAttempt | undefined;
  private defaultShortcutReservedAction: { action: string | undefined } | undefined;
  readonly undo = new UndoManager();

  constructor(private readonly host: PromptsmithHost) {}

  /**
   * The reserved pi action bound to Alt+P, if any; pi then skips Promptsmith's Alt+P.
   * Resolved once from pi's keybindings so registration, status and settings agree.
   */
  getDefaultShortcutReservedAction(): string | undefined {
    this.defaultShortcutReservedAction ??= {
      action: this.host.resolveDefaultShortcutReservedAction(),
    };
    return this.defaultShortcutReservedAction.action;
  }

  getSettings(): PromptsmithSettings {
    return cloneSettings(this.settings);
  }

  replaceSettings(settings: PromptsmithSettings): void {
    this.settings = cloneSettings(settings);
    this.lastDraftResolution = undefined;
  }

  persistSettings(settings: PromptsmithSettings): void {
    const nextSettings = cloneSettings(settings);
    writeSettingsToDisk(this.host.settingsPath, nextSettings);
    this.replaceSettings(nextSettings);
  }

  /** Reloads the saved settings. Returns a warning when the file exists but is unusable. */
  restoreSettings(): string | undefined {
    const restored = this.readSettings();
    // A run in flight keeps its lock; only that run's finish releases it.
    this.replaceSettings(restored.settings ?? cloneSettings(DEFAULT_SETTINGS));
    this.lastEnhancementAttempt = undefined;
    this.undo.clear();
    return restored.warning;
  }

  private readSettings(): ReturnType<typeof readSettingsFromDisk> {
    const { settingsPath, legacySettingsPath } = this.host;
    const restored = readSettingsFromDisk(settingsPath);
    if (!restored.missing || !legacySettingsPath) {
      return restored;
    }

    // Read-only fallback: the next save writes to the new location.
    const legacy = readSettingsFromDisk(legacySettingsPath);
    if (legacy.missing || !legacy.settings) {
      return legacy.missing ? restored : legacy;
    }
    return {
      settings: legacy.settings,
      warning: `Promptsmith loaded its settings from the old location ${legacySettingsPath}. Change any setting once (or move the file) to store them in ${settingsPath}.`,
    };
  }

  getLastDraftResolution(): PromptsmithDraftResolution | undefined {
    return this.lastDraftResolution ? { ...this.lastDraftResolution } : undefined;
  }

  rememberDraftResolution(resolution: PromptsmithDraftResolution): void {
    this.lastDraftResolution = { ...resolution };
  }

  getLastEnhancementAttempt(): PromptsmithEnhancementAttempt | undefined {
    return this.lastEnhancementAttempt
      ? {
          ...this.lastEnhancementAttempt,
          ...(this.lastEnhancementAttempt.enhancerModel
            ? { enhancerModel: { ...this.lastEnhancementAttempt.enhancerModel } }
            : {}),
        }
      : undefined;
  }

  rememberEnhancementAttempt(attempt: PromptsmithEnhancementAttempt): void {
    this.lastEnhancementAttempt = {
      ...attempt,
      ...(attempt.enhancerModel ? { enhancerModel: { ...attempt.enhancerModel } } : {}),
    };
  }

  isBusy(): boolean {
    return this.busy;
  }

  tryStartEnhancement(): boolean {
    if (this.busy) return false;
    this.busy = true;
    return true;
  }

  finishEnhancement(): void {
    this.busy = false;
  }
}

function readSettingsFromDisk(path: string): {
  settings?: PromptsmithSettings;
  warning?: string;
  missing?: boolean;
} {
  const fallback = "Promptsmith is using its default settings until you save one.";
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") {
      return { missing: true };
    }
    return { warning: `Promptsmith could not read ${path}: ${describeError(error)}. ${fallback}` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { warning: `Promptsmith could not parse ${path}: ${describeError(error)}. ${fallback}` };
  }

  const settings = sanitizeSettings(parsed);
  return settings
    ? { settings }
    : {
        warning: `Promptsmith does not recognize the settings in ${path} (expected version ${DEFAULT_SETTINGS.version}). ${fallback}`,
      };
}

export function sanitizeSettings(value: unknown): PromptsmithSettings | undefined {
  if (!isRecord(value)) return undefined;
  if (value.version !== DEFAULT_SETTINGS.version) return undefined;

  const fixedEnhancerModel = sanitizeModelRef(value.fixedEnhancerModel);
  const familyEnhancerModels = sanitizeFamilyEnhancerModels(value.familyEnhancerModels);

  return {
    version: DEFAULT_SETTINGS.version,
    enabled: readBoolean(value.enabled, DEFAULT_SETTINGS.enabled),
    shortcutEnabled: readBoolean(value.shortcutEnabled, DEFAULT_SETTINGS.shortcutEnabled),
    shortcutKey: readShortcutKey(value.shortcutKey),
    targetFamilyMode: readTargetFamilyMode(value.targetFamilyMode),
    fallbackFamily:
      value.fallbackFamily === "gpt" || value.fallbackFamily === "claude"
        ? value.fallbackFamily
        : DEFAULT_SETTINGS.fallbackFamily,
    exactModelOverrides: sanitizeExactOverrides(value.exactModelOverrides),
    familyOverrides: sanitizeFamilyOverrides(value.familyOverrides),
    enhancerModelMode: readEnhancerModelMode(value.enhancerModelMode),
    ...(fixedEnhancerModel ? { fixedEnhancerModel } : {}),
    ...(familyEnhancerModels ? { familyEnhancerModels } : {}),
    includeRecentConversation: readBoolean(
      value.includeRecentConversation,
      DEFAULT_SETTINGS.includeRecentConversation
    ),
    includeProjectMetadata: readBoolean(
      value.includeProjectMetadata,
      DEFAULT_SETTINGS.includeProjectMetadata
    ),
    statusBarEnabled: readBoolean(value.statusBarEnabled, DEFAULT_SETTINGS.statusBarEnabled),
    rewriteStrength: readRewriteStrength(value.rewriteStrength),
    rewriteMode: readRewriteMode(value.rewriteMode),
    previewBeforeReplace: readBoolean(
      value.previewBeforeReplace,
      DEFAULT_SETTINGS.previewBeforeReplace
    ),
    autoSendEnhancedPrompt: readBoolean(
      value.autoSendEnhancedPrompt,
      DEFAULT_SETTINGS.autoSendEnhancedPrompt
    ),
    autoSendBusyBehavior: readAutoSendBusyBehavior(value.autoSendBusyBehavior),
    preserveCodeBlocks: readBoolean(value.preserveCodeBlocks, DEFAULT_SETTINGS.preserveCodeBlocks),
    enhancementTimeoutMs: readEnhancementTimeoutMs(value.enhancementTimeoutMs),
  };
}

export function cloneSettings(settings: PromptsmithSettings): PromptsmithSettings {
  return {
    ...settings,
    exactModelOverrides: settings.exactModelOverrides.map((entry) => ({ ...entry })),
    familyOverrides: settings.familyOverrides.map((entry) => ({ ...entry })),
    ...(settings.fixedEnhancerModel
      ? { fixedEnhancerModel: { ...settings.fixedEnhancerModel } }
      : {}),
    ...(settings.familyEnhancerModels
      ? {
          familyEnhancerModels: {
            ...(settings.familyEnhancerModels.gpt
              ? { gpt: { ...settings.familyEnhancerModels.gpt } }
              : {}),
            ...(settings.familyEnhancerModels.claude
              ? { claude: { ...settings.familyEnhancerModels.claude } }
              : {}),
            ...(settings.familyEnhancerModels.gemini
              ? { gemini: { ...settings.familyEnhancerModels.gemini } }
              : {}),
          },
        }
      : {}),
  };
}

// Write a sibling temp file and rename it over the settings file, so a crash or a
// full disk mid-write cannot leave a truncated file behind. A symlinked settings
// file (e.g. from a dotfiles repo) is written through, so the link stays.
function writeSettingsToDisk(path: string, settings: PromptsmithSettings): void {
  const target = resolveSymlinkTarget(path);
  mkdirSync(dirname(target), { recursive: true });
  const tempPath = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(tempPath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    renameSync(tempPath, target);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function resolveSymlinkTarget(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") {
      return path;
    }
    throw error;
  }
}

function sanitizeExactOverrides(value: unknown): ExactModelOverride[] {
  if (!Array.isArray(value)) return [];
  const exactOverrides = value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const ref = sanitizeModelRef(entry);
    const family = readFamily(entry.family, undefined);
    return ref && family ? [{ ...ref, family }] : [];
  });
  return dedupeExactOverrides(exactOverrides);
}

function sanitizeFamilyOverrides(value: unknown): FamilyOverride[] {
  if (!Array.isArray(value)) return [];
  const familyOverrides = value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const family = readFamily(entry.family, undefined);
    const pattern = typeof entry.pattern === "string" ? entry.pattern.trim() : "";
    return family && pattern ? [{ pattern, family }] : [];
  });
  return dedupeFamilyOverrides(familyOverrides);
}

function sanitizeModelRef(value: unknown): ModelRef | undefined {
  if (!isRecord(value)) return undefined;
  const provider = typeof value.provider === "string" ? value.provider.trim() : "";
  const id = typeof value.id === "string" ? value.id.trim() : "";
  if (!provider || !id) return undefined;
  return { provider, id };
}

function dedupeExactOverrides(overrides: ExactModelOverride[]): ExactModelOverride[] {
  const seen = new Set<string>();
  const deduped: ExactModelOverride[] = [];

  for (const entry of [...overrides].reverse()) {
    const key = `${normalize(entry.provider)}/${normalize(entry.id)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.unshift(entry);
  }

  return deduped;
}

function dedupeFamilyOverrides(overrides: FamilyOverride[]): FamilyOverride[] {
  const seen = new Set<string>();
  const deduped: FamilyOverride[] = [];

  for (const entry of [...overrides].reverse()) {
    const key = normalize(entry.pattern);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.unshift(entry);
  }

  return deduped;
}

function sanitizeFamilyEnhancerModels(value: unknown): FamilyEnhancerModels | undefined {
  if (!isRecord(value)) return undefined;
  const gpt = sanitizeModelRef(value.gpt);
  const claude = sanitizeModelRef(value.claude);
  const gemini = sanitizeModelRef(value.gemini);
  if (!gpt && !claude && !gemini) return undefined;
  return {
    ...(gpt ? { gpt } : {}),
    ...(claude ? { claude } : {}),
    ...(gemini ? { gemini } : {}),
  };
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readFamily<TFallback extends string | undefined>(
  value: unknown,
  fallback: TFallback
): PromptsmithFamily | TFallback {
  return isPromptsmithFamily(value) ? value : fallback;
}

function readShortcutKey(value: unknown): string {
  if (typeof value !== "string") {
    return DEFAULT_SETTINGS.shortcutKey;
  }

  return validateShortcutKey(value).normalized ?? DEFAULT_SETTINGS.shortcutKey;
}

function readTargetFamilyMode(value: unknown): PromptsmithSettings["targetFamilyMode"] {
  return value === "auto" || isPromptsmithFamily(value) ? value : DEFAULT_SETTINGS.targetFamilyMode;
}

function readEnhancerModelMode(value: unknown): PromptsmithSettings["enhancerModelMode"] {
  return value === "active" || value === "fixed" || value === "family-linked"
    ? value
    : DEFAULT_SETTINGS.enhancerModelMode;
}

function readRewriteStrength(value: unknown): PromptsmithSettings["rewriteStrength"] {
  return value === "light" || value === "balanced" || value === "strong"
    ? value
    : DEFAULT_SETTINGS.rewriteStrength;
}

function readRewriteMode(value: unknown): PromptsmithSettings["rewriteMode"] {
  return value === "auto" || value === "plain" || value === "execution-contract"
    ? value
    : DEFAULT_SETTINGS.rewriteMode;
}

function readAutoSendBusyBehavior(value: unknown): PromptsmithSettings["autoSendBusyBehavior"] {
  return value === "steer" || value === "followUp" ? value : DEFAULT_SETTINGS.autoSendBusyBehavior;
}

function readEnhancementTimeoutMs(value: unknown): number {
  if (!Number.isInteger(value)) {
    return DEFAULT_ENHANCEMENT_TIMEOUT_MS;
  }

  const timeoutMs = Number(value);
  if (timeoutMs < MIN_ENHANCEMENT_TIMEOUT_MS || timeoutMs > MAX_ENHANCEMENT_TIMEOUT_MS) {
    return DEFAULT_ENHANCEMENT_TIMEOUT_MS;
  }

  return timeoutMs;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
