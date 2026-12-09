import { type Context, type Message } from "@earendil-works/pi-ai";
import { buildRewriteInstructions } from "../contracts.js";
import { buildSentinelReminder } from "../parser.js";
import { type PromptsmithContextPayload } from "../types.js";
import { FAMILY_PROFILES, type FamilyProfile } from "./families.js";

export function buildStrategyRequest(context: PromptsmithContextPayload): Context {
  const profile = FAMILY_PROFILES[context.targetFamily];
  const userMessage: Message = {
    role: "user",
    timestamp: Date.now(),
    content: [
      {
        type: "text",
        text: [
          section("rewrite_instructions", buildRewriteInstructions(context).join("\n")),
          section(
            "target_model_guidance",
            [
              `Apply ${profile.source} to the rewrite:`,
              ...[
                ...profile.style,
                // Light rewrites add no checks, reports or stop rules.
                ...(context.rewriteStrength === "light" ? [] : profile.additions),
              ].map((rule) => `- ${rule}`),
            ].join("\n")
          ),
          buildContextSections(context),
        ].join("\n\n"),
      },
    ],
  };

  return { systemPrompt: buildSystemPrompt(profile, context), messages: [userMessage] };
}

function buildSystemPrompt(profile: FamilyProfile, context: PromptsmithContextPayload): string {
  return [
    `You are Promptsmith. You rewrite a user's draft into the prompt a ${profile.label} model, working as a Pi coding agent, will act on. Your rewrite replaces the draft in the user's editor, so it must read as the user's own request, addressed to the agent.`,
    "",
    "Keep:",
    "- The user's intent and scope. The rewrite asks for the same work, not more or less.",
    "- Every concrete detail exactly as written: file paths, commands, identifiers, error text, URLs, numbers, quoted text and acceptance criteria.",
    context.preserveCodeBlocks
      ? "- Code blocks and inline code byte for byte, including each fence and its language tag or lack of one; the user turned on code preservation."
      : "- The meaning of code blocks; you may trim or reformat them where that makes the prompt clearer.",
    "",
    "For every target model:",
    "- Make the action level plain. If the user wants an explanation, review or plan, the prompt asks for a report and no edits. If the user wants a change, it asks the agent to make the change rather than suggest it.",
    "- When the user wants work done, write direct requests ('Change X so that Y'), not questions or suggestions, so the agent acts on them. A question the user wants answered stays a question.",
    "- Keep absolute words (always, never, must, only) for real invariants and give each its scope. Write judgment calls as conditional rules, and drop capitals or 'CRITICAL' used for emphasis: current models over-apply shouted rules.",
    "- State each rule once, and remove contradictions and filler; contradictory rules make agents less reliable than missing ones.",
    "",
    "Do not:",
    "- Invent facts, files, commands, requirements or context the draft and the context sections do not give. When the agent will need something the draft lacks, tell it how to find it out instead.",
    "- Answer the draft or do its task. You only rewrite it, and you do not use tools.",
    "- Comment on your rewrite.",
    "",
    buildSentinelReminder(),
  ].join("\n");
}

function buildContextSections(context: PromptsmithContextPayload): string {
  const sections: string[] = [];

  if (context.activeModel) {
    sections.push(
      section(
        "target_model",
        `${context.activeModel.provider}/${context.activeModel.id} (${FAMILY_PROFILES[context.targetFamily].label} family)`
      )
    );
  }

  if (context.recentConversation.length > 0) {
    sections.push(
      section(
        "recent_conversation",
        [
          "Recent turns of the session, for resolving references in the draft such as 'that bug' or 'the same file'. Carry over only what the draft depends on.",
          "",
          context.recentConversation.map((entry) => `[${entry.role}] ${entry.text}`).join("\n\n"),
        ].join("\n")
      )
    );
  }

  if (context.projectMetadata) {
    sections.push(
      section(
        "project",
        [
          `cwd: ${context.projectMetadata.cwd}`,
          ...(context.projectMetadata.gitBranch
            ? [`git branch: ${context.projectMetadata.gitBranch}`]
            : []),
        ].join("\n")
      )
    );
  }

  if (context.droppedContext.length > 0) {
    sections.push(
      section(
        "omitted_context",
        `Left out to fit the enhancer's context window: ${context.droppedContext.join(", ")}.`
      )
    );
  }

  if (context.slashCommand) {
    const { name, kind, description } = context.slashCommand;
    sections.push(
      section(
        "slash_command",
        [
          `The editor draft is the argument text for the Pi ${kind} /${name}${description ? ` (${description})` : ""}.`,
          `Pi puts /${name} back in front of your rewrite, so rewrite only the argument text: do not repeat the command or restate what the ${kind} already instructs.`,
        ].join("\n")
      )
    );
  }

  sections.push(section("editor_draft", context.draft));
  return sections.join("\n\n");
}

function section(name: string, body: string): string {
  return `<${name}>\n${body}\n</${name}>`;
}
