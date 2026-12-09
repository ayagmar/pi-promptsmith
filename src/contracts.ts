import {
  type PromptsmithContextPayload,
  type PromptsmithEffectiveRewriteMode,
  type PromptsmithRewriteStrength,
  type PromptsmithTaskIntent,
} from "./types.js";

/** Family-neutral instructions: what to produce for this mode, strength and intent. */
export function buildRewriteInstructions(context: PromptsmithContextPayload): string[] {
  return [
    describeMode(context.effectiveRewriteMode),
    describeStrength(context.rewriteStrength),
    ...(context.preserveCodeBlocks && /```|`[^`\n]+`/.test(context.draft)
      ? [
          "Copy the draft's code blocks and inline code unchanged: same fence lines, same language tag or none, same content.",
        ]
      : []),
    // Intent guidance adds checks and reports, which a light rewrite leaves out.
    ...(context.effectiveRewriteMode === "execution-contract" && context.rewriteStrength !== "light"
      ? [
          `${describeIntent(context.intent)} This task type is guessed from keywords: where the draft asks for something else, such as edits in a review or only an answer to a question, follow the draft.`,
        ]
      : context.intent === "explain"
        ? ["The user wants an explanation: keep the prompt a question to answer, not a task plan."]
        : []),
  ];
}

function describeMode(mode: PromptsmithEffectiveRewriteMode): string {
  return mode === "execution-contract"
    ? "Compile the draft into the smallest task contract that makes it executable for a coding agent: the goal, the context it needs, the constraints, what done means and how to check it, and what to report at the end. Include a part only when the draft supports it, and leave out empty sections."
    : "Rewrite the draft into a clearer, stronger prompt. Keep it a request written in prose or light structure; do not turn it into a sectioned task contract unless the draft already reads that way.";
}

function describeStrength(strength: PromptsmithRewriteStrength): string {
  switch (strength) {
    case "light":
      return "Rewrite strength is light: fix ambiguity, missing scope and ordering, and keep the user's wording and length close to the draft. Add nothing the draft does not ask for: no sections, verification steps or reporting requirements, even in a task contract. This limit wins over the mode description and the target model guidance.";
    case "balanced":
      return "Rewrite strength is balanced: restructure where it helps, and for changes add the success criteria and the checks to run that the task implies, keeping the prompt as short as the task allows.";
    case "strong":
      return "Rewrite strength is strong: rebuild the prompt for the target model, adding the goal, context, constraints, done criteria and output expectations the task needs, still without inventing facts.";
  }
}

function describeIntent(intent: PromptsmithTaskIntent): string {
  switch (intent) {
    case "implement":
      return "This is implementation work: state the feature goal, its scope boundary, the constraints, how to verify it works, and the summary to report.";
    case "debug":
      return "This is debugging work: have the agent reproduce or confirm the problem before editing, fix the root cause rather than the symptom, add a regression test when practical, and verify the fix.";
    case "refactor":
      return "This is a refactor: behavior must not change. Have the agent keep public APIs unless asked, remove the duplication or dead code the draft targets, and run the checks that prove behavior held.";
    case "review":
      return "This is a review: the agent reads and reports without editing. Ask for findings first, ordered by severity, each with its location and a concrete failure scenario, and no redesign unless the user asked.";
    case "research":
      return "This is research: the agent gathers facts and reports without editing. Say which sources count, ask for citations when the web is used, what to do when evidence is missing, and to end with a recommendation.";
    case "docs":
      return "This is documentation work: name the docs to update, keep them matching current behavior, and keep examples and commands runnable.";
    case "test-fix":
      return "This is a failing test: have the agent reproduce the failure, decide whether the code or the test is wrong, fix that layer, and rerun the affected tests.";
    case "explain":
      return "The user wants an explanation: the agent reads and explains without editing, unless the draft also asks for changes.";
    case "general":
      return "The task type is unclear: keep the contract to what the draft states, without guessing at missing requirements.";
  }
}
