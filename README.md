# pi-promptsmith

Promptsmith is a prompt-rewriting extension for [Pi](https://github.com/earendil-works/pi-mono). It takes the rough draft in your Pi editor and turns it into a clearer, stronger prompt without making you leave the editor.

![Promptsmith demo](./promptsmith.gif)

It supports two output styles:

- **Plain rewrite** — tighten and clarify the prompt
- **Execution contract** — turn a rough task into a compact, agent-executable spec

## Installation

Requires Pi 1.0 or newer. With older Pi releases, install `npm:pi-promptsmith@0.4.0`.

Run it once in Pi without installing:

```bash
pi -e npm:pi-promptsmith
```

Install it as a Pi package:

```bash
pi install npm:pi-promptsmith
```

Or install directly from git:

```bash
pi install git:github.com/ayagmar/pi-promptsmith
```

Update it with `pi update npm:pi-promptsmith` or `pi update --extensions`. Since Pi 1.0, a bare `pi update` only updates Pi itself.

## Quick start

Write a rough request in the Pi editor, then:

- press `Alt+P` by default (or your custom Promptsmith shortcut), or
- run `/promptsmith`

On Windows and WSL, Pi 1.0 uses `Alt+P` for "cycle to previous model" and does not let extensions take it over, so Promptsmith leaves it to Pi there. The same happens on any platform where your Pi `keybindings.json` gives `Alt+P` to one of Pi's reserved actions; if you move Pi's action off `Alt+P` there, Promptsmith takes it after `/reload`. Pick another key (for example `Ctrl+Alt+P`) under **Keyboard shortcut** in `/promptsmith settings`, or use `/promptsmith`.

Promptsmith rewrites the current draft directly in the editor.

To undo the last enhancement:

- run `/promptsmith undo`

## How it works

Promptsmith looks at:

- the current editor draft
- your configured rewrite mode
- the selected model family / routing rules
- optional context settings, if enabled

Supported target families, each with rules taken from its vendor's current prompting guide:

- `gpt`: OpenAI's guidance for GPT-5.6 and GPT-6. Outcome first, success criteria, stop rules and decision rules instead of step lists, lean wording.
- `claude`: Anthropic's best practices for Claude 5 models. Explicit scope (Claude follows instructions literally), XML tags around pasted logs and code with the request after them, constraints phrased as what to do, with their reason.
- `gemini`: Google's prompt design strategies for Gemini 3 and 4. A direct goal sentence, constraints and output format first, long material next, the specific ask last, one structure style.

For every family, the rewrite keeps your intent, paths, commands and quoted text, says whether the agent should report or make changes, names how to verify the work, and drops shouted rules (ALL CAPS, "CRITICAL"), which current models over-apply. The rewrite strength setting changes how much it restructures: `light` keeps your wording, `strong` rebuilds the prompt.

### Slash commands in the draft

When the draft starts with a skill or prompt template, such as `/skill:review check the auth flow`, Promptsmith keeps `/skill:review` as written and rewrites only the text after it. The enhancer is told which command the text belongs to, so it does not repeat what the skill already says.

Promptsmith does not rewrite drafts that start with an extension command (for example `/promptsmith mode plain`), because code reads those arguments, not a model. It also leaves prompt templates alone when they read arguments by position (`$1`, `${@:2}`), since a rewrite would shift them. Anything else that starts with `/`, such as a path, is rewritten as ordinary text. With auto-send on, the kept command is sent so that pi expands it, as if you had submitted it yourself.

## Rewrite modes

### `auto` (default)

Promptsmith uses deterministic local heuristics to decide whether the draft should become:

- a **plain rewrite**, or
- an **execution contract**

`auto` tends to choose **execution-contract** for coding-agent work such as:

- implementing a feature
- debugging or fixing a bug
- refactoring
- reviewing code
- researching an approach
- updating docs
- adding or fixing tests

`auto` tends to choose **plain** for things like:

- explanations
- brainstorming
- ideation
- prose cleanup
- open-ended chat

### `plain`

Always produce a stronger prompt without deliberately compiling it into an execution contract.

### `execution-contract`

Always produce a compact task spec that is easier for a coding agent to execute.

## What execution-contract mode does

Execution-contract rewrites stay compact, but make the task more explicit when useful, including things like:

- goal
- relevant context
- constraints
- files or surfaces to inspect
- expected change
- verification steps
- output expectations

It is intentionally **not** a giant fixed template. Promptsmith keeps concrete user details such as file paths, commands, APIs, and acceptance criteria, while avoiding made-up requirements.

Family-aware behavior still applies:

- **GPT-style** rewrites follow OpenAI prompt guidance: outcome-first, compact, explicit about success criteria/constraints/output/stop rules when useful, and light on process scaffolding
- **Claude-style** rewrites can use stronger structure, including XML-like sections when that genuinely helps

## Examples

### Plain rewrite

Draft:

```text
can you rewrite this prompt so it sounds better and asks for a short explanation of how model routing works
```

Typical result:

```text
Explain how Promptsmith model routing works. Keep the explanation concise and practical. Focus on how the active model, explicit overrides, and fallback rules determine the final target family.
```

### Execution contract

Draft:

```text
add rewrite mode support for promptsmith and make status show what mode it picks
```

Typical result:

```text
Goal
Add rewrite mode support to Promptsmith and update status reporting so it shows both the configured mode and the resolved mode for the current editor draft.

Constraints
- Preserve current preview, undo, timeout, and cancellation behavior.
- Keep settings persisted globally across Pi sessions.
- Do not add extra model calls.

What to inspect
- command handling and persisted settings
- enhancement request shaping
- status reporting
- settings UI

Verification
- update or add tests for mode persistence, command handling, and status output
- run the relevant project checks
```

## Commands

Main commands:

- `/promptsmith` — enhance the current editor draft
- `/promptsmith undo` — restore the previous pre-enhancement draft
- `/promptsmith status` — show current configuration and runtime state
- `/promptsmith settings` — open the interactive settings UI
- `/promptsmith reset-settings` — restore saved global defaults

### Interactive settings UX

Inside the interactive settings and model pickers:

- lists wrap around at the top and bottom
- large model lists are paginated to stay compact
- press `/` to open search in the compact selector
- `PageUp` / `PageDown` switch pages in paginated selectors
- the keyboard shortcut row lets you turn the shortcut on or off, remap it, or reset it to `Alt+P`
- you can toggle auto-send if you want Promptsmith to submit the refined prompt immediately after rewriting
- if auto-send is on, you can choose whether a busy Pi session gets the refined prompt as a steer message or a follow-up
- auto-send leaves the refined prompt in the editor when pi cannot take it: no model selected, no usable credentials, the session is compacting, or the reviewed text now starts with an extension command or positional template
- when remapping, press the new key combo directly; `Esc` cancels and `Backspace` resets to default

Quick config:

- `/promptsmith enable`
- `/promptsmith disable`
- `/promptsmith family auto|gpt|claude|gemini`
- `/promptsmith mode auto|plain|execution-contract`
- `/promptsmith enhancer-model active`
- `/promptsmith enhancer-model fixed <provider>/<id>`
- `/promptsmith enhancer-model family-linked <gpt-provider>/<gpt-id> <claude-provider>/<claude-id> [<gemini-provider>/<gemini-id>]`
- `/promptsmith map active <gpt|claude|gemini>`
- `/promptsmith map set <provider>/<id> <gpt|claude|gemini>`
- `/promptsmith map add <pattern> <gpt|claude|gemini>`
- `/promptsmith map remove <pattern>`
- `/promptsmith conversation on|off`
- `/promptsmith project-metadata on|off`
- `/promptsmith status-bar on|off`
- `/promptsmith strength light|balanced|strong`
- `/promptsmith preview on|off`
- `/promptsmith auto-send on|off`
- `/promptsmith auto-send-when-busy steer|follow-up`
- `/promptsmith preserve-code on|off`
- `/promptsmith timeout <seconds>`

## Settings at a glance

Promptsmith saves global settings in:

```text
~/.pi/agent/promptsmith-settings.json
```

That is Pi's agent directory, so `PI_CODING_AGENT_DIR` moves it along with the rest of Pi's config.

Promptsmith 0.4.0 and earlier always used `~/.pi/agent`, even with `PI_CODING_AGENT_DIR` set. If you set that variable, move `promptsmith-settings.json` into your agent directory. Until you do, Promptsmith reads the old file, warns at startup, and writes to the new location the next time you change a setting.

Important defaults:

- keyboard shortcut = `Alt+P` (not available on Windows and WSL; see Quick start)
- rewrite mode = `auto`
- rewrite strength = `balanced`
- status bar = `off`
- recent conversation = `off`
- project metadata = `off`
- preview before replace = `false`
- auto-send refined prompt = `false`
- auto-send while busy = `steer`
- preserve code blocks = `true`
- enhancement timeout = `45s`

## What context Promptsmith uses

By default, Promptsmith is fairly lightweight. It always uses:

- the current editor draft
- the chosen rewrite mode
- target-family routing
- local intent detection

Optional context:

- **Recent conversation** — recent user and assistant messages from the current session branch, as the model sees them: compacted turns and content removed or replaced by context edits are left out
- **Project metadata** — current working directory and git branch, if available

It does **not** automatically read your repository files, `AGENTS.md`, or README by default.

## Status

There are two ways to see status:

- optional footer status bar
- `/promptsmith status`

`/promptsmith status` reports things like:

- whether the footer status bar is enabled
- configured rewrite mode
- resolved target family
- timeout
- current draft intent and effective rewrite mode, when the editor is readable
- the last enhancement outcome, enhancer model, and whether a format-retry was needed
- the last enhancement failure detail when a model breaks the sentinel contract

Outside interactive editor mode, draft-aware status degrades gracefully.

## Routing

Target-family routing order:

1. forced family mode when not `auto`
2. exact model overrides
3. pattern overrides
4. built-in defaults
5. fallback family

Built-in defaults match the model name first, so gateways and clouds that serve several vendors (OpenRouter, Bedrock, Vertex, GitHub Copilot) route each model by what it is:

- `gpt*` and o-series names → `gpt` (`openai/gpt-6.2-sol` on OpenRouter, `gpt-5.6-sol` on Codex)
- `claude*` and `kimi*` names → `claude` (`anthropic/claude-*` on OpenRouter, `us.anthropic.claude-*` on Bedrock, `claude-*` on Vertex)
- `gemini*` and `gemma*` names → `gemini`
- otherwise the provider decides: `openai`, `openai-codex` → `gpt`; `anthropic`, `moonshotai`, `moonshotai-cn`, `kimi-coding` → `claude`; `google`, `google-vertex` → `gemini`

The fallback family for unmatched models is `gpt` or `claude`.

Going back to Promptsmith 0.4 after choosing Gemini settings: 0.4 ignores a `gemini` target family, Gemini routing overrides and the Gemini enhancer model, and drops them from the settings file the next time it saves a change.

Enhancer model execution is configured separately:

- `active`
- `fixed`
- `family-linked`: one model per family. GPT and Claude models are required; the Gemini model is optional, and without it Gemini-style rewrites use the fallback family's model. Setups saved by 0.4, when Gemini models routed to the fallback family, keep working unchanged.

## Safety guarantees

Promptsmith keeps a few important guarantees:

- the editor is not mutated on failure
- the editor is not mutated on cancellation
- hung requests time out instead of spinning forever
- preview mode lets you review before replace
- only one enhancement runs at a time
- output must contain exactly one sentinel block
- invalid model-output failures say whether the model missed the sentinel, emitted multiple blocks, added extra text, or returned an empty block
- a model that returns its answer only in the reasoning channel is accepted when that reasoning is exactly one sentinel block; failure previews name the stop reason (for example `length` or `toolUse`) and note a thinking-only reply
- enhancer calls go through Pi's model registry, so API keys, OAuth logins, `models.json` headers, custom providers and virtual models work as they do in the main session
- provider errors (missing credentials, rate limits, outages) are reported directly instead of as output-format failures, and are not retried
- a bad first model response is retried once with a stricter format reminder before Promptsmith fails closed
- pasted blocks are enhanced in full (Pi expands its paste markers), and a cancelled or failed run puts the draft back with its pasted content
- oversized drafts fail clearly instead of being truncated silently
- intent detection is local and deterministic; it does not use a second model call

## Runtime support

- **Interactive TUI** (`ctx.mode === "tui"`, regular and fullscreen): full support
- **RPC:** `/promptsmith status` and the quick config commands work. Enhancement, undo and the settings UI report that they need interactive mode, because Pi RPC cannot read the editor buffer or show custom dialogs
- **print/json:** editor-dependent actions are unsupported. Command messages go to stdout in print mode and to stderr in json mode, so the JSON event stream stays valid

## Development

```bash
git clone https://github.com/ayagmar/pi-promptsmith.git
cd pi-promptsmith
pnpm install
pnpm run check
```

Load the local extension in Pi:

```bash
pi -e ./src/index.ts
```

## Releasing

Releases are cut from GitHub Actions — never from a laptop.

1. Merge Conventional Commits (`feat:`, `fix:`, `feat!:` …) into `master`.
2. Run **Actions → Release → Run workflow** (or `gh workflow run release.yml -f increment=auto`).
   `auto` derives the bump from the commits; pick `patch`/`minor`/`major` to override. Tick `dry_run` to preview.
3. The workflow runs `pnpm run check`, then release-it bumps `package.json`, updates `CHANGELOG.md`,
   tags `vX.Y.Z`, pushes and creates the GitHub release, and finally `npm publish` publishes with
   provenance through npm trusted publishing (OIDC — no npm token stored in the repo).

Preview locally with `pnpm release:dry`.
