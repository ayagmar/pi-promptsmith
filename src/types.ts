import { type Api, type Context, type Model } from "@earendil-works/pi-ai";
import { type ExtensionContext } from "@earendil-works/pi-coding-agent";

export const PROMPTSMITH_FAMILIES = ["gpt", "claude", "gemini"] as const;
export type PromptsmithFamily = (typeof PROMPTSMITH_FAMILIES)[number];
/** Families an unrouted model can default to. Gemini models are recognized by name. */
export type PromptsmithFallbackFamily = Exclude<PromptsmithFamily, "gemini">;

export function isPromptsmithFamily(value: unknown): value is PromptsmithFamily {
  return PROMPTSMITH_FAMILIES.some((family) => family === value);
}
export type PromptsmithTargetFamilyMode = "auto" | PromptsmithFamily;
export type PromptsmithEnhancerModelMode = "active" | "fixed" | "family-linked";
export type PromptsmithRewriteStrength = "light" | "balanced" | "strong";
export type PromptsmithRewriteMode = "auto" | "plain" | "execution-contract";
export type PromptsmithEffectiveRewriteMode = Exclude<PromptsmithRewriteMode, "auto">;
export type PromptsmithAutoSendBusyBehavior = "steer" | "followUp";
export type PromptsmithTaskIntent =
  | "implement"
  | "debug"
  | "refactor"
  | "review"
  | "research"
  | "docs"
  | "test-fix"
  | "explain"
  | "general";

export interface ModelRef {
  provider: string;
  id: string;
}

export interface ExactModelOverride extends ModelRef {
  family: PromptsmithFamily;
}

export interface FamilyOverride {
  pattern: string;
  family: PromptsmithFamily;
}

export interface FamilyEnhancerModels {
  gpt?: ModelRef;
  claude?: ModelRef;
  /** Optional: without it, Gemini-style rewrites use the fallback family's model. */
  gemini?: ModelRef;
}

export interface PromptsmithSettings {
  version: 1;
  enabled: boolean;
  shortcutEnabled: boolean;
  shortcutKey: string;
  targetFamilyMode: PromptsmithTargetFamilyMode;
  fallbackFamily: PromptsmithFallbackFamily;
  exactModelOverrides: ExactModelOverride[];
  familyOverrides: FamilyOverride[];
  enhancerModelMode: PromptsmithEnhancerModelMode;
  fixedEnhancerModel?: ModelRef;
  familyEnhancerModels?: FamilyEnhancerModels;
  includeRecentConversation: boolean;
  includeProjectMetadata: boolean;
  statusBarEnabled: boolean;
  rewriteStrength: PromptsmithRewriteStrength;
  rewriteMode: PromptsmithRewriteMode;
  previewBeforeReplace: boolean;
  autoSendEnhancedPrompt: boolean;
  autoSendBusyBehavior: PromptsmithAutoSendBusyBehavior;
  preserveCodeBlocks: boolean;
  enhancementTimeoutMs: number;
}

export interface ResolvedTargetFamily {
  family: PromptsmithFamily;
  source: "forced" | "exact-override" | "pattern-override" | "builtin" | "fallback";
  matchedRule?: string;
}

export interface ResolvedEnhancerModel {
  mode: PromptsmithEnhancerModelMode;
  family: PromptsmithFamily;
  model: Model<Api>;
  label: string;
}

export interface ConversationExcerpt {
  role: "user" | "assistant";
  text: string;
}

export interface ProjectMetadata {
  cwd: string;
  gitBranch?: string;
}

/** A skill or prompt template that leads the draft; the draft is its argument text. */
export interface PromptsmithSlashCommand {
  name: string;
  kind: "skill" | "prompt template";
  description?: string;
}

export interface PromptsmithContextPayload {
  draft: string;
  slashCommand?: PromptsmithSlashCommand;
  activeModel?: ModelRef;
  targetFamily: PromptsmithFamily;
  rewriteStrength: PromptsmithRewriteStrength;
  configuredRewriteMode: PromptsmithRewriteMode;
  effectiveRewriteMode: PromptsmithEffectiveRewriteMode;
  intent: PromptsmithTaskIntent;
  preserveCodeBlocks: boolean;
  recentConversation: ConversationExcerpt[];
  projectMetadata?: ProjectMetadata;
  droppedContext: string[];
}

export interface EnhancementPreparation {
  resolvedTargetFamily: ResolvedTargetFamily;
  enhancerModel: ResolvedEnhancerModel;
  promptContext: PromptsmithContextPayload;
  request: Context;
}

export interface PromptsmithDraftResolution {
  intent: PromptsmithTaskIntent;
  effectiveRewriteMode: PromptsmithEffectiveRewriteMode;
}

/** Whether the format retry ran: not at all, without a usable reply, or successfully. */
export type EnhancementRetry = "none" | "retried" | "recovered";

export interface PromptsmithEnhancementAttempt {
  outcome: "success" | "cancelled" | "failed";
  /** Absent when the run failed before an enhancer model was chosen. */
  enhancerModel?: ModelRef;
  retry: EnhancementRetry;
  detail?: string;
}

export interface PromptsmithStatusSnapshot {
  settings: PromptsmithSettings;
  activeModel?: ModelRef;
  resolvedTargetFamily?: ResolvedTargetFamily;
  enhancerModeLabel: string;
  busy: boolean;
  undoAvailable: boolean;
  currentDraftResolution?: PromptsmithDraftResolution;
  lastDraftResolution?: PromptsmithDraftResolution;
  lastEnhancementAttempt?: PromptsmithEnhancementAttempt;
}

export interface PromptsmithRuntimeSupport {
  interactiveTui: boolean;
  reason?: string;
}

export interface ParsedPromptsmithCommand {
  name: string;
  args: string[];
}

export interface BuildPromptContextOptions {
  ctx: ExtensionContext;
  draft: string;
  slashCommand?: PromptsmithSlashCommand;
  settings: PromptsmithSettings;
  activeModel: Model<Api> | undefined;
  targetFamily: PromptsmithFamily;
  enhancerModel: Model<Api>;
  exec: (
    command: string,
    args: string[]
  ) => Promise<{ stdout: string; stderr: string; code: number }>;
}
