import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getPromptsmithArgumentCompletions, handlePromptsmithCommand } from "./commands.js";
import { DEFAULT_SHORTCUT_KEY, EXTENSION_COMMAND } from "./constants.js";
import {
  type CompleteFn,
  createModelRegistryCompleteFn,
  runEnhancementWithLoader,
} from "./enhance.js";
import { handlePromptsmithShortcut } from "./shortcut.js";
import { formatShortcutKey } from "./shortcut-key.js";
import { createHost, PromptsmithRuntimeState } from "./state.js";
import { PromptsmithEditorShortcut } from "./ui/promptsmith-editor.js";
import { openSettingsUi } from "./ui/settings.js";
import { refreshStatusLine } from "./ui/status.js";

export default function promptsmithExtension(pi: ExtensionAPI): void {
  createPromptsmithExtension(pi, { runtime: new PromptsmithRuntimeState(createHost()) });
}

export function createPromptsmithExtension(
  pi: ExtensionAPI,
  options: { runtime: PromptsmithRuntimeState; completeFn?: CompleteFn }
): void {
  const { runtime } = options;
  let lastSettingsWarning: string | undefined;

  const refreshStatus = (ctx: ExtensionContext): void => {
    editorShortcut.sync(ctx);
    refreshStatusLine(ctx, runtime);
  };

  const openSettings = async (ctx: ExtensionContext): Promise<void> => {
    await openSettingsUi(ctx, runtime, { refreshStatus });
  };

  const services = (ctx: ExtensionContext) => ({
    completeFn: options.completeFn ?? createModelRegistryCompleteFn(ctx.modelRegistry),
    exec: pi.exec.bind(pi),
    sendUserMessage: pi.sendUserMessage.bind(pi),
    getCommands: pi.getCommands.bind(pi),
    refreshStatus,
    runCancellableTask: runEnhancementWithLoader,
    openSettings,
  });

  const editorShortcut = new PromptsmithEditorShortcut(
    () => runtime.getSettings(),
    (ctx) => {
      void handlePromptsmithShortcut(ctx, runtime, services(ctx));
    }
  );

  const triggerDefaultShortcut = async (ctx: ExtensionContext): Promise<void> => {
    const settings = runtime.getSettings();
    if (settings.enabled && !settings.shortcutEnabled) {
      ctx.ui.notify("Promptsmith shortcut is disabled globally.", "info");
      return;
    }

    const customKey = editorShortcut.effectiveKey;
    if (settings.enabled && customKey && customKey !== DEFAULT_SHORTCUT_KEY) {
      ctx.ui.notify(`Promptsmith shortcut is now ${formatShortcutKey(customKey)}.`, "info");
      return;
    }

    await handlePromptsmithShortcut(ctx, runtime, services(ctx));
  };

  const restorePersistedSettings = (ctx: ExtensionContext): void => {
    // session_tree reloads the settings too; only warn when the problem is new.
    const warning = runtime.restoreSettings();
    if (warning && warning !== lastSettingsWarning && ctx.hasUI) {
      ctx.ui.notify(warning, "warning");
    }
    lastSettingsWarning = warning;
    refreshStatus(ctx);
  };

  pi.on("session_start", (_event, ctx) => {
    restorePersistedSettings(ctx);
  });
  pi.on("session_tree", (_event, ctx) => {
    restorePersistedSettings(ctx);
  });
  pi.on("model_select", (_event, ctx) => {
    refreshStatus(ctx);
  });
  pi.on("session_shutdown", (_event, ctx) => {
    editorShortcut.uninstall(ctx);
  });

  pi.registerCommand(EXTENSION_COMMAND, {
    description: "Enhance the current editor prompt in-place",
    getArgumentCompletions: getPromptsmithArgumentCompletions,
    handler: async (args, ctx) => {
      await handlePromptsmithCommand(args, ctx, runtime, services(ctx));
    },
  });

  // Where pi's keybindings give Alt+P to a reserved action (by default model
  // cycling on Windows and WSL), pi would skip this registration with a startup
  // warning; a custom shortcut still works there.
  if (!runtime.getDefaultShortcutReservedAction()) {
    pi.registerShortcut(DEFAULT_SHORTCUT_KEY, {
      description: "Enhance the current editor prompt",
      handler: async (ctx) => {
        await triggerDefaultShortcut(ctx);
      },
    });
  }
}
