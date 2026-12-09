import { readFileSync } from "node:fs";
import { parseFrontmatter, type SlashCommandInfo } from "@earendil-works/pi-coding-agent";
import { type PromptsmithSlashCommand } from "./types.js";

/**
 * How a draft that may start with a Pi slash command is enhanced.
 *
 * - `text`: no known command leads the draft; enhance all of it.
 * - `command-arguments`: a skill or prompt template leads the draft and reads its
 *   arguments as free text, so enhance only them and put the command back in front.
 * - `refused`: the command's arguments must not be rewritten, because code parses
 *   them (extension commands) or a template reads them by position.
 */
export type DraftCommandSplit =
  | { kind: "text" }
  | { kind: "command-arguments"; command: PromptsmithSlashCommand; prefix: string; body: string }
  | { kind: "refused"; name: string; reason: string };

/**
 * pi does not export its command parsing, so this mirrors AgentSession.prompt():
 * the submitted text is trimmed, then extension commands and skills take the name
 * up to the first space and are tried first, then prompt templates take it up to
 * any whitespace. Which commands exist comes from pi.getCommands().
 */
export function splitDraftCommand(
  draft: string,
  commands: readonly SlashCommandInfo[]
): DraftCommandSplit {
  const leading = /^\s*/.exec(draft)?.[0] ?? "";
  const text = draft.slice(leading.length);
  // pi parses the submitted text, which its editor trims at both ends.
  const submitted = text.trimEnd();
  if (!submitted.startsWith("/")) {
    return { kind: "text" };
  }

  const spaceIndex = submitted.indexOf(" ");
  const spaceName = spaceIndex === -1 ? submitted.slice(1) : submitted.slice(1, spaceIndex);
  const templateName = /^\/(\S+)/.exec(submitted)?.[1];
  const command =
    commands.find((entry) => entry.source === "extension" && entry.name === spaceName) ??
    commands.find((entry) => entry.source === "skill" && entry.name === spaceName) ??
    commands.find((entry) => entry.source === "prompt" && entry.name === templateName);
  if (!command) {
    return { kind: "text" };
  }

  if (command.source === "extension") {
    return {
      kind: "refused",
      name: command.name,
      reason: "its arguments go to an extension command, not to the model",
    };
  }

  if (command.source === "prompt") {
    const reason = findPositionalArgumentsProblem(command);
    if (reason) {
      return { kind: "refused", name: command.name, reason };
    }
  }

  const nameEnd = command.name.length + 1;
  const separator = /^\s*/.exec(text.slice(nameEnd))?.[0] ?? "";
  return {
    kind: "command-arguments",
    command: {
      name: command.name,
      kind: command.source === "skill" ? "skill" : "prompt template",
      ...(command.description?.trim() ? { description: command.description.trim() } : {}),
    },
    prefix: `${leading}${text.slice(0, nameEnd)}${separator || " "}`,
    body: text.slice(nameEnd + separator.length),
  };
}

// The placeholders pi's substituteArgs() fills by position: $1, ${1:-default}, ${@:2}.
// $ARGUMENTS and $@ take all arguments as one string, which a rewrite keeps intact.
const POSITIONAL_PLACEHOLDER = /\$\d|\$\{\d+:-|\$\{@:\d/;

// pi exports no template loader, so this reads the template's file. An edit made since
// pi loaded it is seen here before pi reloads it.
function findPositionalArgumentsProblem(command: SlashCommandInfo): string | undefined {
  let body: string;
  try {
    body = parseFrontmatter(readFileSync(command.sourceInfo.path, "utf8")).body;
  } catch {
    return "Promptsmith could not read the template to check how it uses its arguments";
  }
  return POSITIONAL_PLACEHOLDER.test(body)
    ? "the template reads its arguments by position ($1, $2, ...), which a rewrite would break"
    : undefined;
}
