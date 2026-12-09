import { type SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import { type PromptsmithSlashCommand } from "./types.js";

/**
 * How a draft that may start with a Pi slash command is enhanced.
 *
 * - `text`: no known command leads the draft; enhance all of it.
 * - `command-arguments`: a skill or prompt template leads the draft. Its arguments
 *   reach the model, so enhance only them and put the command back in front.
 * - `extension-command`: an extension command leads the draft. Its arguments are
 *   parsed by code, so rewriting them would break the command.
 */
export type DraftCommandSplit =
  | { kind: "text" }
  | { kind: "command-arguments"; command: PromptsmithSlashCommand; prefix: string; body: string }
  | { kind: "extension-command"; name: string };

/**
 * pi does not export its command parsing, so this mirrors it: prompt templates
 * (expandPromptTemplate) take the name up to any whitespace, while skills and
 * extension commands (AgentSession) take it up to the first space. Which commands
 * exist comes from pi.getCommands().
 */
export function splitDraftCommand(
  draft: string,
  commands: readonly SlashCommandInfo[]
): DraftCommandSplit {
  if (!draft.startsWith("/")) {
    return { kind: "text" };
  }

  const templateName = /^\/(\S+)/.exec(draft)?.[1];
  const spaceIndex = draft.indexOf(" ");
  const spaceName = spaceIndex === -1 ? draft.slice(1) : draft.slice(1, spaceIndex);

  const template = commands.find(
    (entry) => entry.source === "prompt" && entry.name === templateName
  );
  const command =
    template ?? commands.find((entry) => entry.source !== "prompt" && entry.name === spaceName);
  if (!command) {
    return { kind: "text" };
  }

  if (command.source === "extension") {
    return { kind: "extension-command", name: command.name };
  }

  const nameEnd = command.name.length + 1;
  const separator = /^\s*/.exec(draft.slice(nameEnd))?.[0] ?? "";
  return {
    kind: "command-arguments",
    command: {
      name: command.name,
      kind: command.source === "skill" ? "skill" : "prompt template",
      ...(command.description?.trim() ? { description: command.description.trim() } : {}),
    },
    prefix: `${draft.slice(0, nameEnd)}${separator || " "}`,
    body: draft.slice(nameEnd + separator.length),
  };
}
