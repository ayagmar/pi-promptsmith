import { type Api, type Model } from "@earendil-works/pi-ai";
import {
  type PromptsmithFamily,
  type PromptsmithSettings,
  type ResolvedTargetFamily,
} from "./types.js";

export function resolveTargetFamily(
  settings: PromptsmithSettings,
  activeModel: Model<Api> | undefined
): ResolvedTargetFamily {
  if (settings.targetFamilyMode !== "auto") {
    return { family: settings.targetFamilyMode, source: "forced" };
  }

  if (!activeModel) {
    return { family: settings.fallbackFamily, source: "fallback" };
  }

  const provider = normalize(activeModel.provider);
  const id = normalize(activeModel.id);
  const providerAndId = `${provider}/${id}`;

  const exact = settings.exactModelOverrides.find(
    (entry) => normalize(entry.provider) === provider && normalize(entry.id) === id
  );
  if (exact) {
    return {
      family: exact.family,
      source: "exact-override",
      matchedRule: `${exact.provider}/${exact.id}`,
    };
  }

  const pattern = settings.familyOverrides.find((entry) =>
    matchesPattern(entry.pattern, providerAndId, id)
  );
  if (pattern) {
    return { family: pattern.family, source: "pattern-override", matchedRule: pattern.pattern };
  }

  const builtin = resolveBuiltinFamily(provider, id);
  if (builtin) {
    return builtin;
  }

  return { family: settings.fallbackFamily, source: "fallback" };
}

export function matchesPattern(pattern: string, providerAndId: string, id: string): boolean {
  const normalizedPattern = normalize(pattern);
  if (!normalizedPattern) return false;

  const candidates = normalizedPattern.includes("/") ? [providerAndId] : [id, providerAndId];
  return candidates.some((candidate) => globToRegExp(normalizedPattern).test(candidate));
}

export function normalize(value: string): string {
  return value.trim().toLowerCase();
}

interface BuiltinRule {
  family: PromptsmithFamily;
  /** Shown as the matched rule in /promptsmith status. */
  rule: string;
  name: RegExp;
  providers: readonly string[];
}

// Model names decide first: gateways, Bedrock, Vertex and Copilot serve several
// vendors' models. Provider ids (pi's built-in providers) only catch the vendor's
// own models whose names do not say it, such as "chat-latest" or Kimi Code's "k3".
const BUILTIN_RULES: readonly BuiltinRule[] = [
  {
    family: "claude",
    rule: "claude*|kimi*|anthropic|moonshotai|kimi-coding",
    name: /^(?:claude|kimi)/,
    providers: ["anthropic", "moonshot", "moonshotai", "moonshotai-cn", "kimi-coding"],
  },
  {
    family: "gemini",
    rule: "gemini*|gemma*|google",
    name: /^(?:gemini|gemma)/,
    providers: ["google", "google-vertex"],
  },
  {
    family: "gpt",
    rule: "gpt*|o<n>*|openai",
    name: /^(?:gpt|o[1-9])/,
    providers: ["openai", "openai-codex"],
  },
];

function resolveBuiltinFamily(provider: string, id: string): ResolvedTargetFamily | undefined {
  const name = modelName(id);
  const match =
    BUILTIN_RULES.find((rule) => rule.name.test(name)) ??
    BUILTIN_RULES.find((rule) => rule.providers.includes(provider));
  return match ? { family: match.family, source: "builtin", matchedRule: match.rule } : undefined;
}

// Gateways put the vendor in the id ("anthropic/claude-…" on OpenRouter and Vercel,
// "@cf/moonshotai/kimi-…" on Cloudflare) and Bedrock adds a region and vendor
// ("us.anthropic.claude-…", "us-gov.anthropic.…"; Kimi K2 Thinking uses "moonshot." rather
// than "moonshotai."). Match the built-in rules on the model name itself.
function modelName(id: string): string {
  return id
    .slice(id.lastIndexOf("/") + 1)
    .replace(/^(?:[a-z0-9-]+\.)*(?:anthropic|openai|google|moonshot(?:ai)?)\./, "");
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\*/g, ".*")}$`, "i");
}

export function describeResolvedFamily(
  resolved: ResolvedTargetFamily,
  mode: PromptsmithSettings["targetFamilyMode"]
): string {
  return mode === "auto" ? `auto→${resolved.family}` : resolved.family;
}
