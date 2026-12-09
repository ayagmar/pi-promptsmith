import { PROMPTSMITH_FAMILIES, type PromptsmithSettings } from "./types.js";

export const EXTENSION_NAME = "pi-promptsmith";
export const EXTENSION_COMMAND = "promptsmith";
// Free in pi except on Windows and WSL, where pi uses it for app.model.cycleBackward.
export const DEFAULT_SHORTCUT_KEY = "alt+p";

const SETTINGS_VERSION = 1;
export const SENTINEL_OPEN = "<promptsmith-enhanced-prompt>";
export const SENTINEL_CLOSE = "</promptsmith-enhanced-prompt>";

export const MAX_STATUS_MODEL_ID_LENGTH = 28;
export const ESTIMATED_FIXED_PROMPT_OVERHEAD_TOKENS = 1_200;
export const MAX_PROJECT_METADATA_TOKENS = 80;
export const MAX_RECENT_CONVERSATION_TOKENS = 800;
export const MAX_CONVERSATION_MESSAGES = 4;
export const DEFAULT_OUTPUT_RESERVE_TOKENS = 1_024;
export const MAX_OUTPUT_RESERVE_TOKENS = 2_048;
export const ENHANCER_MAX_OUTPUT_TOKENS = 1_200;
// Extra output budget for reasoning models that cannot turn thinking off.
export const ENHANCER_REASONING_HEADROOM_TOKENS = 4_096;
export const MIN_ENHANCEMENT_TIMEOUT_MS = 5_000;
export const DEFAULT_ENHANCEMENT_TIMEOUT_MS = 45_000;
export const MAX_ENHANCEMENT_TIMEOUT_MS = 300_000;

export const DEFAULT_SETTINGS: PromptsmithSettings = {
  version: SETTINGS_VERSION,
  enabled: true,
  shortcutEnabled: true,
  shortcutKey: DEFAULT_SHORTCUT_KEY,
  targetFamilyMode: "auto",
  fallbackFamily: "gpt",
  exactModelOverrides: [],
  familyOverrides: [],
  enhancerModelMode: "active",
  includeRecentConversation: false,
  includeProjectMetadata: false,
  statusBarEnabled: false,
  rewriteStrength: "balanced",
  rewriteMode: "auto",
  previewBeforeReplace: false,
  autoSendEnhancedPrompt: false,
  autoSendBusyBehavior: "steer",
  preserveCodeBlocks: true,
  enhancementTimeoutMs: DEFAULT_ENHANCEMENT_TIMEOUT_MS,
};

const FAMILY_ARG = PROMPTSMITH_FAMILIES.join("|");
export const FAMILY_LINKED_USAGE =
  "enhancer-model family-linked <gpt-provider>/<gpt-id> <claude-provider>/<claude-id> [<gemini-provider>/<gemini-id>]";
export const MAP_USAGE = {
  active: `map active <${FAMILY_ARG}>`,
  set: `map set <provider>/<id> <${FAMILY_ARG}>`,
  add: `map add <pattern> <${FAMILY_ARG}>`,
};

// Every /promptsmith form; the help text and argument completions are built from it.
const COMMAND_USAGE = [
  "",
  "undo",
  "status",
  "settings",
  "reset-settings",
  "enable|disable",
  `family auto|${FAMILY_ARG}`,
  "mode auto|plain|execution-contract",
  "enhancer-model active",
  "enhancer-model fixed <provider>/<id>",
  FAMILY_LINKED_USAGE,
  MAP_USAGE.active,
  MAP_USAGE.set,
  MAP_USAGE.add,
  "map remove <pattern>",
  "conversation on|off",
  "project-metadata on|off",
  "status-bar on|off",
  "strength light|balanced|strong",
  "preview on|off",
  "auto-send on|off",
  "auto-send-when-busy steer|follow-up",
  "preserve-code on|off",
  "timeout <seconds>",
];

export const HELP_LINES = COMMAND_USAGE.map((usage) =>
  usage ? `/${EXTENSION_COMMAND} ${usage}` : `/${EXTENSION_COMMAND}`
).join("\n");

export const SUBCOMMAND_NAMES = [
  ...new Set(COMMAND_USAGE.flatMap((usage) => (usage.split(" ")[0] ?? "").split("|"))),
]
  .filter(Boolean)
  .concat("help");
