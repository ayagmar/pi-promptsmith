import {
  CustomEditor,
  type ExtensionContext,
  type KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import { type EditorComponent, type EditorTheme, type TUI } from "@earendil-works/pi-tui";
import { getCustomShortcutKey, matchesCustomShortcut } from "../shortcut-key.js";
import { type PromptsmithSettings } from "../types.js";

export function createBasePromptsmithEditor(
  tui: TUI,
  theme: EditorTheme,
  keybindings: KeybindingsManager
): EditorComponent {
  // Same as pi's default editor; pi copies padding and autocomplete onto it.
  return new CustomEditor(tui, theme, keybindings, { embedWorkingStatus: true });
}

function attachPromptsmithShortcut(
  editor: EditorComponent,
  keybindings: KeybindingsManager,
  getSettings: () => PromptsmithSettings,
  onPromptsmithShortcut: () => void
): EditorComponent {
  const handleBaseInput = editor.handleInput.bind(editor);

  editor.handleInput = (data: string): void => {
    if (matchesCustomShortcut(data, getSettings(), keybindings.getEffectiveConfig())) {
      onPromptsmithShortcut();
      return;
    }

    handleBaseInput(data);
  };

  return editor;
}

type EditorFactory = ReturnType<ExtensionContext["ui"]["getEditorComponent"]>;

/**
 * Whether Promptsmith's editor (which handles a custom shortcut) is installed.
 * `factory` is the one Promptsmith installed and `previousFactory` the editor it
 * wraps and puts back on uninstall, unless another extension has replaced it since.
 * `effectiveKey` is set once pi builds the editor and the shortcut is checked
 * against pi's live keybindings; until then, and when pi holds the key, it is unset.
 */
type EditorShortcutState =
  | { kind: "not-installed" }
  | {
      kind: "installed";
      shortcutKey: string;
      factory: EditorFactory;
      previousFactory: EditorFactory;
      effectiveKey: string | undefined;
    };

export class PromptsmithEditorShortcut {
  private state: EditorShortcutState = { kind: "not-installed" };

  constructor(
    private readonly getSettings: () => PromptsmithSettings,
    private readonly onShortcut: (ctx: ExtensionContext) => void
  ) {}

  /** The custom shortcut that currently triggers Promptsmith, if any. */
  get effectiveKey(): string | undefined {
    return this.state.kind === "installed" ? this.state.effectiveKey : undefined;
  }

  /** Installs, re-keys or removes the editor to match the saved shortcut. */
  sync(ctx: ExtensionContext): void {
    if (ctx.mode !== "tui") {
      return;
    }

    const shortcutKey = getCustomShortcutKey(this.getSettings());
    if (!shortcutKey) {
      this.uninstall(ctx);
      return;
    }
    if (this.state.kind === "installed") {
      if (this.state.shortcutKey === shortcutKey) {
        return;
      }
    }

    // A new key wraps the original editor again, or, when another extension has
    // replaced Promptsmith's since, that extension's editor.
    const previousFactory =
      this.state.kind === "installed" && this.ownsEditor(ctx)
        ? this.state.previousFactory
        : ctx.ui.getEditorComponent();
    const factory: NonNullable<EditorFactory> = (tui, theme, keybindings) => {
      const effectiveKey = getCustomShortcutKey(
        this.getSettings(),
        keybindings.getEffectiveConfig()
      );
      if (this.state.kind === "installed" && this.state.factory === factory) {
        this.state = { ...this.state, effectiveKey };
      }

      const editor =
        previousFactory?.(tui, theme, keybindings) ??
        createBasePromptsmithEditor(tui, theme, keybindings);
      // An editor built from an earlier install (kept inside another extension's
      // editor) stays inert, so one key press never starts two runs.
      return attachPromptsmithShortcut(editor, keybindings, this.getSettings, () => {
        if (this.isCurrent(factory)) {
          this.onShortcut(ctx);
        }
      });
    };
    this.state = {
      kind: "installed",
      shortcutKey,
      factory,
      previousFactory,
      effectiveKey: undefined,
    };
    ctx.ui.setEditorComponent(factory);
  }

  /** Puts back the wrapped editor, unless another extension has replaced Promptsmith's. */
  uninstall(ctx: ExtensionContext): void {
    if (this.ownsEditor(ctx) && this.state.kind === "installed") {
      ctx.ui.setEditorComponent(this.state.previousFactory);
    }
    this.state = { kind: "not-installed" };
  }

  private isCurrent(factory: EditorFactory): boolean {
    return this.state.kind === "installed" && this.state.factory === factory;
  }

  private ownsEditor(ctx: ExtensionContext): boolean {
    return this.state.kind === "installed" && ctx.ui.getEditorComponent() === this.state.factory;
  }
}
