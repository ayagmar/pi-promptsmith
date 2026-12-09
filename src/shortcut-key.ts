import { Key, type KeyId, matchesKey } from "@earendil-works/pi-tui";
import { DEFAULT_SHORTCUT_KEY } from "./constants.js";
import { type PromptsmithSettings } from "./types.js";

const MODIFIER_ORDER = ["ctrl", "shift", "alt", "super"] as const;
const MODIFIERS = new Set<string>(MODIFIER_ORDER);
// pi-tui's Key table names every special and symbol key its KeyId grammar accepts.
// Keyed by lower case; the value is pi's spelling (pageup -> pageUp), used for display.
const PI_KEY_NAMES = new Map<string, string>(
  Object.values(Key).flatMap((name) =>
    typeof name === "string" ? [[name.toLowerCase(), name] as const] : []
  )
);
// pi-tui's matchesKey() never matches these keys once a modifier is held.
const UNMODIFIABLE_KEYS = new Set<string>([
  "escape",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
]);

interface ShortcutParts {
  modifiers: string[];
  key: string;
}

type EffectiveKeybindings = Record<string, string | string[] | undefined>;

export function normalizeShortcutKey(value: string | undefined): string | undefined {
  const parts = parseShortcutParts(value);
  if (!parts) {
    return undefined;
  }

  const key = normalizeBaseKey(parts.key);
  if (!key) {
    return undefined;
  }

  const modifierSet = new Set<string>();
  for (const modifier of parts.modifiers) {
    if (!MODIFIERS.has(modifier) || modifierSet.has(modifier)) {
      return undefined;
    }
    modifierSet.add(modifier);
  }

  const orderedModifiers = MODIFIER_ORDER.filter((modifier) => modifierSet.has(modifier));
  return [...orderedModifiers, key].join("+");
}

export function validateShortcutKey(
  value: string,
  effectiveKeybindings?: EffectiveKeybindings
): { normalized?: string; error?: string } {
  const normalized = normalizeShortcutKey(value);
  if (!normalized) {
    return {
      error: "Use a valid Pi key combo like Alt+P or Ctrl+Alt+P.",
    };
  }

  const parts = normalized.split("+");
  if (!hasShortcutModifier(parts)) {
    return {
      error:
        "Promptsmith shortcuts must include Ctrl, Alt or Super so normal typing keeps working.",
    };
  }

  // pi-tui splits key ids on "+", so it can never match a shortcut whose key is "+".
  if (normalized.endsWith("++")) {
    return {
      error: "Pi cannot match the + key in a shortcut. Pick a different key.",
    };
  }

  if (UNMODIFIABLE_KEYS.has(parts.at(-1) ?? "")) {
    return {
      error: "Pi cannot detect Escape or F1-F12 with modifiers held. Pick a different key.",
    };
  }

  const conflictAction = effectiveKeybindings
    ? findShortcutConflictAction(normalized, effectiveKeybindings)
    : undefined;
  if (conflictAction) {
    return {
      error: `That key is already used by Pi for ${formatShortcutConflictAction(conflictAction)}. Pick a different shortcut.`,
    };
  }

  return { normalized };
}

export function findShortcutConflictAction(
  shortcutKey: string,
  effectiveKeybindings: EffectiveKeybindings
): string | undefined {
  const normalized = normalizeShortcutKey(shortcutKey);
  if (!normalized) {
    return undefined;
  }

  for (const [action, keys] of Object.entries(effectiveKeybindings)) {
    const keyList = Array.isArray(keys) ? keys : [keys];
    if (keyList.some((key) => normalizeShortcutKey(key) === normalized)) {
      return action;
    }
  }

  return undefined;
}

export function formatShortcutKey(value: string | undefined): string {
  const normalized = normalizeShortcutKey(value);
  const parts = normalized ? parseShortcutParts(normalized) : undefined;
  if (parts) {
    return formatShortcutParts(parts);
  }

  const fallbackNormalized = normalizeShortcutKey(DEFAULT_SHORTCUT_KEY);
  const fallbackParts = fallbackNormalized ? parseShortcutParts(fallbackNormalized) : undefined;
  return fallbackParts ? formatShortcutParts(fallbackParts) : DEFAULT_SHORTCUT_KEY;
}

/** Describes a pi action for messages, e.g. "the previous model". */
export function describePiAction(action: string): string {
  return action === "app.model.cycleBackward"
    ? "the previous model"
    : formatShortcutConflictAction(action);
}

export function isDefaultShortcutConfigured(settings: PromptsmithSettings): boolean {
  return normalizeShortcutKey(settings.shortcutKey) === DEFAULT_SHORTCUT_KEY;
}

export function getCustomShortcutKey(
  settings: PromptsmithSettings,
  effectiveKeybindings?: EffectiveKeybindings
): KeyId | undefined {
  if (!settings.enabled || !settings.shortcutEnabled) {
    return undefined;
  }

  // Same rules as the capture dialog, so a shortcut it accepts also works.
  const shortcutKey = validateShortcutKey(settings.shortcutKey, effectiveKeybindings).normalized;
  if (!shortcutKey || shortcutKey === DEFAULT_SHORTCUT_KEY) {
    return undefined;
  }

  // Normalized combos use pi-tui's KeyId grammar; matchesKey() ignores case.
  return shortcutKey as KeyId;
}

export function matchesCustomShortcut(
  data: string,
  settings: PromptsmithSettings,
  effectiveKeybindings: EffectiveKeybindings
): boolean {
  const shortcutKey = getCustomShortcutKey(settings, effectiveKeybindings);
  if (!shortcutKey) {
    return false;
  }

  return matchesKey(data, shortcutKey);
}

function parseShortcutParts(value: string | undefined): ShortcutParts | undefined {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return undefined;
  }

  const parts =
    trimmed === "+"
      ? ["+"]
      : trimmed.endsWith("+")
        ? [
            ...trimmed
              .slice(0, -1)
              .split("+")
              .map((part) => part.trim())
              .filter(Boolean),
            "+",
          ]
        : trimmed
            .split("+")
            .map((part) => part.trim())
            .filter(Boolean);
  if (parts.length === 0) {
    return undefined;
  }

  const key = parts.at(-1);
  if (!key) {
    return undefined;
  }

  return {
    modifiers: parts.slice(0, -1),
    key,
  };
}

function normalizeBaseKey(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  if (/^[a-z0-9]$/.test(value)) {
    return value;
  }

  if (value === "return") return "enter";
  if (value === "esc") return "escape";
  return PI_KEY_NAMES.has(value) ? value : undefined;
}

function hasShortcutModifier(tokens: Iterable<string>): boolean {
  for (const token of tokens) {
    if (token === "ctrl" || token === "alt" || token === "super") {
      return true;
    }
  }

  return false;
}

function formatShortcutConflictAction(action: string): string {
  const normalized = action
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[._\s-]+/)
    .filter(Boolean)
    .map((part) => part.toLowerCase());

  const visibleParts =
    normalized[0] === "app" || normalized[0] === "tui" ? normalized.slice(1) : normalized;

  return visibleParts.join(" ") || action;
}

function formatShortcutParts(parts: ShortcutParts): string {
  return [...parts.modifiers, parts.key].map(formatShortcutToken).join("+");
}

// pi's keyText() and rawKeyHint() print lower case ("alt+p") with theme colors; messages here use "Alt+P".
function formatShortcutToken(token: string): string {
  const name = PI_KEY_NAMES.get(token) ?? token;
  return name.slice(0, 1).toUpperCase() + name.slice(1);
}
