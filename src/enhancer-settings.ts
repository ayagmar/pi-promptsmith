import { type ModelRef, type PromptsmithFamily, type PromptsmithSettings } from "./types.js";

// Full reset to the active model, dropping every saved enhancer model. Used by the
// explicit `/promptsmith enhancer-model active` command.
export function setActiveEnhancerModelMode(settings: PromptsmithSettings): PromptsmithSettings {
  const next = { ...settings, enhancerModelMode: "active" as const };
  delete next.fixedEnhancerModel;
  delete next.familyEnhancerModels;
  return next;
}

// Switch to the active model from the settings menu. Family models picked so far
// are kept, so a single pick still counts when the other family is chosen later.
export function switchToActiveEnhancerModel(settings: PromptsmithSettings): PromptsmithSettings {
  const next: PromptsmithSettings = { ...settings, enhancerModelMode: "active" };
  delete next.fixedEnhancerModel;
  return next;
}

// Family models picked so far are kept for a later family-linked setup.
export function setFixedEnhancerModel(
  settings: PromptsmithSettings,
  modelRef: ModelRef
): PromptsmithSettings {
  return { ...settings, enhancerModelMode: "fixed", fixedEnhancerModel: modelRef };
}

// Fixed mode needs the fixed model, so clearing it falls back to the active model.
// Family models picked in the meantime are kept for a later family-linked setup.
export function clearFixedEnhancerModel(settings: PromptsmithSettings): PromptsmithSettings {
  const next: PromptsmithSettings = {
    ...settings,
    enhancerModelMode:
      settings.enhancerModelMode === "fixed" ? "active" : settings.enhancerModelMode,
  };
  delete next.fixedEnhancerModel;
  return next;
}

// One family model is kept on its own until GPT and Claude both have a model.
// Only then does the enhancer switch to family-linked mode, so the current mode
// (and its fixed model) keeps working in between. The Gemini model is optional.
export function setFamilyEnhancerModel(
  settings: PromptsmithSettings,
  family: PromptsmithFamily,
  modelRef: ModelRef
): PromptsmithSettings {
  const familyEnhancerModels = {
    ...(settings.familyEnhancerModels ?? {}),
    [family]: modelRef,
  };
  // The optional Gemini pick never completes the required pair, so it keeps the mode.
  if (family === "gemini" || !familyEnhancerModels.gpt || !familyEnhancerModels.claude) {
    return { ...settings, familyEnhancerModels };
  }

  const next: PromptsmithSettings = {
    ...settings,
    enhancerModelMode: "family-linked",
    familyEnhancerModels,
  };
  delete next.fixedEnhancerModel;
  return next;
}

// Family-linked mode needs the GPT and Claude models, so clearing one of them falls
// back to the active model while the other families keep their selection.
export function clearFamilyEnhancerModel(
  settings: PromptsmithSettings,
  family: PromptsmithFamily
): PromptsmithSettings {
  const familyEnhancerModels = { ...(settings.familyEnhancerModels ?? {}) };
  delete familyEnhancerModels[family];

  const next: PromptsmithSettings = {
    ...settings,
    enhancerModelMode:
      settings.enhancerModelMode === "family-linked" && family !== "gemini"
        ? "active"
        : settings.enhancerModelMode,
    familyEnhancerModels,
  };
  if (!familyEnhancerModels.gpt && !familyEnhancerModels.claude && !familyEnhancerModels.gemini) {
    delete next.familyEnhancerModels;
  }
  return next;
}
