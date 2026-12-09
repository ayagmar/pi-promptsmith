import { type PromptsmithFamily } from "../types.js";

export interface FamilyProfile {
  /** How the target is named to the enhancer, e.g. "GPT". */
  label: string;
  /** Where the guidance comes from, so the enhancer can weigh it. */
  source: string;
  /** How to write the prompt. Always applies. */
  style: readonly string[];
  /** What to add to it (checks, reports, stop rules). Skipped by light rewrites. */
  additions: readonly string[];
}

/**
 * Rewrite rules per target family, distilled from each vendor's current prompting
 * guide (checked 2026-12): OpenAI's GPT-5.6 and GPT-6.2 guidance, Anthropic's
 * Claude prompting best practices (Claude 5 family), and Google's Gemini prompt
 * design strategies (Gemini 3 and 4).
 */
export const FAMILY_PROFILES: Record<PromptsmithFamily, FamilyProfile> = {
  gpt: {
    label: "GPT",
    source: "OpenAI's prompting guidance for GPT-5.6 and GPT-6 models",
    style: [
      "Lead with the outcome in a sentence or two.",
      "Prefer decision rules and stop conditions over step-by-step procedures. Spell out steps only when their order matters to the user.",
      "Use short Markdown headings or labeled lines when structure helps; XML is fine when the draft already uses it. GPT models are concise by default, so add length guidance only when length matters.",
    ],
    additions: [
      "After the outcome, say what success looks like: the deliverable, the checks that must pass, and the output shape.",
      "Say when the agent should stop and report, and when it should ask first: only for a real blocker, a destructive or external action, or a change of scope. Otherwise let it state reasonable assumptions and keep going.",
      "For coding work, name the conventions to follow, the existing code to reuse, how narrow the change should be, and the validation to run (targeted tests, type check, lint, build), and ask the agent to say which check it could not run.",
      "For research or factual work, say which sources count, how to cite them, and what to do when evidence is missing.",
    ],
  },
  claude: {
    label: "Claude",
    source: "Anthropic's Claude prompting best practices for Claude 5 models",
    style: [
      "Be explicit about scope. Claude models follow instructions literally and do not generalize them, so write 'every call site' or 'all files under src/' when that is what the user means.",
      "When the prompt mixes instructions with pasted logs, code or documents, wrap each block in a descriptive XML tag such as <logs>, <code> or <context>, and put the request after the material. A short request with nothing pasted stays plain prose.",
      "Phrase constraints as what to do rather than what to avoid, and keep the reason the user gave for a constraint, since Claude generalizes better from the reason than from the rule.",
    ],
    additions: [
      "For changes, say how to confirm the work is done (the test, type check or build that exercises the change) and ask the agent to say which check it could not run.",
      "For long or multi-part tasks, ask the agent to keep going until each part is done and checked, and to finish with a short report a reader without context can follow.",
    ],
  },
  gemini: {
    label: "Gemini",
    source: "Google's Gemini prompt design strategies for Gemini 3 and 4 models",
    style: [
      "Open with the goal in one direct sentence, without persuasive or motivational wording.",
      "Put the essential constraints and the required output format near the top, long pasted material after them, and end with the specific request, introduced by an anchor such as 'Based on the logs above, ...'.",
      "Pick one structure style for the whole prompt, XML-style tags or Markdown headings, and do not mix them.",
      "Define terms the request depends on ('done', 'small change', 'the API') when the draft or context makes their meaning clear.",
      "Gemini answers tersely by default: when the user wants an explanation or detail, ask for it explicitly. Do not ask for visible step-by-step reasoning.",
    ],
    additions: [
      "For agentic work, say what the agent may assume and when it must stop and ask, and separate safe reads from risky writes.",
    ],
  },
};
