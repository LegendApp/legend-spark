import { createSettingsStore } from "@legendapp/spark/settings";
import { createObservableFile, createObservableSettings } from "@legendapp/spark/settings/observable";
import { parseAccelerator } from "@legendapp/spark/shortcuts";
import * as keyboard from "@legendapp/spark/shortcuts/keyboard";
import * as commands from "@legendapp/spark/shortcuts/commands";
import * as customize from "@legendapp/spark/customize";
import * as files from "@legendapp/spark/files";
import { FileFinder } from "@legendapp/spark/fff";
import * as auth from "@legendapp/spark/auth-session";
import * as ai from "@legendapp/spark/ai";
import * as codex from "@legendapp/spark/ai/codex";
import { SparkError } from "@legendapp/spark/contracts";
import { resolveCommand } from "@legendapp/spark/processes";
import { getStartupTiming } from "@legendapp/spark/diagnostics";
import { getCursorPoint, getDisplays } from "@legendapp/spark/windows";
import { getDisplayDetails, addDisplayListener } from "@legendapp/spark/displays";
import * as printing from "@legendapp/spark/printing";
import * as links from "@legendapp/spark/links";
import * as clipboard from "@legendapp/spark/clipboard";
import * as windows from "@legendapp/spark/windows";
import * as chrome from "@legendapp/spark/windows/macos";
import { setLaunchAtLogin } from "@legendapp/spark/system";
import * as updates from "@legendapp/spark/updates";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

async function rejects(action: () => unknown, code = "E_INVALID_ARGUMENT") {
  try { await action(); } catch (error) {
    if (error instanceof SparkError && error.code === code) return;
    throw error;
  }
  throw new Error(`Expected ${code}`);
}

export async function runMacChecks(check: (name: string, action: () => Promise<void>) => Promise<void>) {
  const root = `${await files.getDirectory("temp")}/gate-${Date.now()}`;
  const path = `${root}/résumé.txt`;
  await files.mkdir(root);
  try {
    await files.writeText(path, "Spark search marker", { coordinated: true });
    await check("native scanner and FFF search agree on a Unicode file", async () => {
      const names: string[] = [];
      const scan = await files.scanFiles([root], { onBatch: batch => names.push(...batch.files.map(file => file.name)) });
      assert(!scan.errors.length && scan.totalFiles === 1 && names[0]?.normalize() === "résumé.txt", JSON.stringify(scan));
      const finder = await FileFinder.create({ basePath: root });
      try {
        const files = await finder.fileSearch("txt");
        assert(files.items.length === 1 && files.items[0].fileName.normalize() === "résumé.txt", "Filename search mismatch");
        const matches = await finder.grep("Spark search marker", { mode: "plain" });
        assert(matches.items.length === 1 && matches.items[0].relativePath.normalize() === "résumé.txt", "Content search mismatch");
        assert((await finder.grep("absent token", { mode: "plain" })).items.length === 0, "Spurious match");
      } finally { await finder.close(); }
    });
    await check("bookmarks, disk space and extended attributes", async () => {
      const bookmark = await files.createBookmark(path);
      const access = await files.accessBookmark(bookmark);
      try { assert(await files.exists(access.path), "Bookmark target missing"); } finally { await access.close(); }
      const text = await files.withBookmarkAccess(bookmark, access => files.readText(access.path));
      assert(text === "Spark search marker", "Reopened the wrong document");
      const key = "so.legend.spark.check";
      await files.setExtendedAttribute(path, key, new Uint8Array([1, 0, 255]));
      assert((await files.listExtendedAttributes(path)).includes(key), "Attribute missing");
      assert((await files.getExtendedAttribute(path, key))?.join() === "1,0,255", "Attribute changed");
      await files.removeExtendedAttribute(path, key);
      assert(await files.getExtendedAttribute(path, key) === null, "Attribute retained");
      await files.setQuarantine(path, { agentName: "Kitchen Sink" });
      assert((await files.getQuarantine(path))?.agentName === "Kitchen Sink", "Quarantine marker missing");
      await files.clearQuarantine(path);
      assert(await files.getQuarantine(path) === null, "Quarantine marker retained");
      const space = await files.getDiskSpace(root);
      assert(space.totalBytes > 0 && space.availableBytes <= space.totalBytes, "Invalid disk size");
      assert((await files.getFileIcon(path, { size: 32 })).length > 8, "Empty icon");
      assert((await files.getApplicationsForFile(path)).length > 0, "No text editor");
      await rejects(() => files.getThumbnail(path, { size: 0 }));
      await rejects(() => files.showQuickLook([]));
      await rejects(() => files.openWithApplication(path, ""));
    });
    await check("native settings and command bindings survive close and reopen", async () => {
      const store = createSettingsStore({ storage: {
        read: async key => await files.exists(key) ? files.readText(key) : undefined,
        write: (key, value) => files.writeText(key, value),
        remove: key => files.remove(key),
      } });
      const key = `${root}/settings.json`;
      await store.set(key, { count: 4 });
      const settings = await createObservableSettings({ path: key, fields: { count: { defaultValue: 0, decode: Number } } });
      try {
        assert(settings.value$.count.get() === 4, "Lost saved setting");
        settings.value$.count.set(5);
      } finally { await settings.close(); }
      const file = await createObservableFile({ path: key, initialValue: 0, decode: value => Number((value as { count: number }).count) });
      try { assert(file.value$.get() === 5, "Pending write lost on close"); } finally { await file.close(); }
      const definitions = [
        { id: "open", title: "Open", defaultBindings: ["Cmd+O"] },
        { id: "save", title: "Save", defaultBindings: ["Cmd+S"] },
      ] as const;
      const save = commands.getDefaultHotkeyBindings(definitions[1]);
      const binding = commands.normalizeHotkeyBindings(["Command+S", "Cmd+S"]);
      assert(commands.hotkeyBindingListsEqual(save, binding) && binding.length === 1, "Equivalent bindings not deduplicated");
      const normalized = commands.normalizeHotkeyFile({ version: commands.hotkeyFileVersion, bindings: { open: binding } }, definitions);
      const snapshot = commands.serializeHotkeyFile(normalized, definitions);
      assert(commands.getHotkeyBindingConflicts(definitions, snapshot.bindings).get("Cmd+S")?.join() === "open,save", "Missing conflict");
      const options = { path: `${root}/hotkeys.json`, definitions };
      const hotkeys = await commands.createHotkeyStore(options);
      try { hotkeys.value$.set(snapshot); } finally { await hotkeys.close(); }
      const reopened = await commands.createHotkeyStore(options);
      try { assert(reopened.value$.bindings.open.get()?.[0] === "Cmd+S", "Binding was not persisted"); }
      finally { await reopened.close(); }
    });
    await check("keyboard modifiers, matching and native registration", async () => {
      const { KeyCodes, KeyText } = keyboard;
      const modifiers = keyboard.createModifierMask(KeyCodes.MODIFIER_COMMAND, KeyCodes.MODIFIER_SHIFT);
      const event = { modifiers, keyCode: KeyCodes.KEY_S, key: "s", windowId: "main", repeated: false, captured: false, consumed: false };
      assert(KeyText[KeyCodes.KEY_RETURN] === "Return" && keyboard.hasModifier(event, KeyCodes.MODIFIER_SHIFT), "Wrong keyboard constants");
      const binding = "Cmd+Shift+S";
      assert(parseAccelerator(binding).modifiers === modifiers && commands.formatHotkey(binding) === "⌘ + ⇧ + S", "Wrong accelerator");
      assert(commands.matchesHotkey(event, binding) && !commands.matchesHotkey(event, "Cmd+S"), "Modifier mismatch");
      const listener = await keyboard.addKeyboardListener("down", () => {});
      try {
        const router = commands.createHotkeyRouter();
        const handle = await router.register({ definitions: [{ id: "save", title: "Save", defaultBindings: [binding] }], handlers: { save: () => true } });
        try { await handle.setEnabled(false); } finally { await handle.remove(); }
      } finally { await listener.remove(); }
    });
    await check("opted-out host refuses customization operations", async () => {
      const listener = customize.onCustomizeState(() => {});
      try {
        const state = await customize.getCustomizeState();
        assert(!state.enabled && !state.ready && !state.busy, "Unexpected customization host");
        for (const action of [customize.showEditor, customize.getEditReview, customize.prepareEditMigration, customize.previewEdit,
          customize.applyEdit, customize.restoreOriginal, customize.cancelEdit,
          customize.beginCustomizeGitHubAuth, customize.completeCustomizeGitHubAuth, customize.signOutCustomizeGitHub]) await rejects(action, "E_UNAVAILABLE");
        await rejects(() => customize.configureCustomize({ kind: "local", model: "", endpoint: "" }));
        await rejects(() => customize.generateEdit(""));
        await rejects(() => customize.submitEditPullRequest({ title: "" }));
      } finally { listener.remove(); }
    });
    await check("bad paths and panel arguments are rejected before opening external UI", async () => {
      await rejects(() => links.openPath("relative.txt"));
      await rejects(() => links.openURL("missing-scheme"));
      await rejects(() => files.revealInFileManager("relative.txt"));
      await rejects(() => printing.print({ type: "text", text: "Test" }, { windowId: "" }));
      await rejects(() => printing.showPageSetup({ windowId: "" }));
      await rejects(() => setLaunchAtLogin("false" as unknown as boolean));
    });
    await check("cleanup failures retain both causes and the retry operation", async () => {
      const read = new Error("read"), close = new Error("close");
      let attempts = 0;
      const failure = new files.FileCleanupError(true, read, close, async () => { attempts++; });
      assert(failure instanceof SparkError && failure.code === "E_NATIVE", "Wrong cleanup error");
      assert(failure.operationFailed && failure.operationError === read && failure.cleanupError === close, "Lost error");
      await failure.retryCleanup();
      assert(attempts === 1, "Retry did not invoke cleanup exactly once");
    });
    await check("driver pasteboard exposes HTML and clears every representation", async () => {
      assert(!(await clipboard.getClipboardFormats()).length, "Expected an empty session pasteboard");
      const html = "<b>gate clipboard</b>";
      assert(await clipboard.setStringAsync(html, { inputFormat: clipboard.StringFormat.HTML }), "Write declined");
      assert((await clipboard.getClipboardFormats()).includes("public.html"), "Missing HTML representation");
      assert((await clipboard.getStringAsync({ preferredFormat: clipboard.StringFormat.HTML })).includes("gate clipboard"), "Missing HTML text");
      await clipboard.clearClipboard();
      assert(!(await clipboard.getClipboardFormats()).length && !await clipboard.hasStringAsync(), "Stale clipboard content");
    });
    await check("navigator owns native toolbar and rejects operations after close", async () => {
      const editor = windows.createWindowsNavigator({
        editor: { id: "gate-editor", component: () => null, options: {
          show: false, size: { width: 560, height: 360 },
          macos: { toolbar: { items: [{ type: "label", id: "state", label: "State", text: "Ready" }] } },
        } },
      });
      const id = editor.getId("editor");
      const opened = await editor.open("editor");
      try {
        assert(opened.id === id && !opened.visible, "Unexpected editor identity or visibility");
        const listener = await chrome.addMacOSWindowListener(id, () => {});
        try {
          await windows.centerWindow(id);
          await windows.setWindowFullscreen(id, false);
          await chrome.setWindowBlur(id, { radius: 3 });
          await chrome.setWindowBlur(id, { radius: 0 });
          await chrome.setToolbarItemText(id, "state", "Saved");
          await rejects(() => chrome.focusToolbarSearch(id, "state"), "E_NOT_FOUND");
          assert(!(await windows.getWindow(id)).fullscreen, "Editor entered fullscreen");
        } finally { await listener.remove(); }
      } finally { await editor.close("editor"); }
      for (const operation of [windows.minimizeWindow, windows.maximizeWindow, windows.unmaximizeWindow]) {
        await rejects(() => operation(id), "E_NOT_FOUND");
      }
    });
    await check("PDF export preserves the selected paper size", async () => {
      const pageSetup = { ...await printing.getDefaultPageSetup(), paperSize: printing.paperSizes.a4 };
      const pdf = `${root}/output.pdf`;
      const result = await printing.exportPDF({ type: "text", text: "Kitchen Sink" }, pdf, { pageSetup });
      assert(result.numberOfPages === 1 && Math.abs(result.pageSetup.paperSize.width - pageSetup.paperSize.width) < 1, "Wrong PDF layout");
      assert((await files.readBytes(pdf)).slice(0, 5).join() === "37,80,68,70,45", "Invalid PDF header");
    });
  } finally { await files.remove(root, { recursive: true }); }

  await check("startup markers and display coordinates", async () => {
    const timing = getStartupTiming();
    assert(Number.isFinite(timing.startTime), "Missing startup time");
    const listener = await addDisplayListener(() => {});
    try {
      const details = await getDisplayDetails(), cursor = await getCursorPoint();
      assert(details.some(d => d.id === cursor.displayId), "Cursor outside known displays");
      assert((await getDisplays()).every(d => details.some(item => item.id === d.id)), "Inconsistent displays");
    } finally { await listener.remove(); }
  });
  await check("authentication validation and native crypto without browser interaction", async () => {
    assert((await auth.getRandomBytesAsync(16)).length === 16, "Wrong random byte count");
    assert(await auth.digestStringAsync("SHA-256", "abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 mismatch");
    assert(auth.maybeCompleteAuthSession().type === "failed", "Unexpected browser session");
    await rejects(() => auth.getRandomBytesAsync(0));
    await rejects(() => auth.createAuthSession({ timeoutMs: -1 }));
    await rejects(() => auth.createAuthSession({ redirectUri: "file:///invalid" }));
    const session = await auth.createAuthSession({ redirectUri: "spark-ks://callback" });
    try { await rejects(() => session.open("https://example.invalid/?state=wrong")); }
    finally { await session.dismiss(); }
  });
  await check("AI command discovery and validation without invoking a provider", async () => {
    const tools = await ai.getAICommandAvailability();
    assert(tools.claude === !!await resolveCommand("claude") && tools.codex === !!await resolveCommand("codex"), "Command discovery mismatch");
    assert(ai.selectPreferredAITool(tools) === tools.preferredTool, "Unexpected preferred tool");
    assert(ai.buildAIInvocation("codex", "sample").input === "sample", "Lost stdin");
    assert(ai.extractJsonCandidate("answer: [1]") === "[1]" && JSON.stringify(ai.parseAIJson("answer: [1]")) === "[1]", "Invalid extraction");
    assert(ai.formatAIErrorOutput("abc", { maxLength: 1 }) === "a...", "Error output was not bounded");
    await rejects(() => ai.runAITool({ tool: "claude", prompt: "" }));
    const availability = await codex.getCodexAvailability();
    assert(availability.available ? availability.codexPath.length > 0 : !!availability.reason, "Invalid Codex availability");
    await rejects(() => codex.runCodexPrompt(""));
    assert(await codex.cancelActiveCodexRuns() === 0, "Unexpected active requests");
    // Availability can start a local app-server even when no prompt runs.
    assert(await codex.shutdownCodex() <= 1 && await codex.shutdownCodex() === 0, "Codex shutdown was not idempotent");
  });
  await check("unconfigured updater rejects operations", async () => {
    const availability = await updates.getUpdateAvailability();
    assert(!availability.available && availability.reason === "unconfigured", "Unexpected update configuration");
    const listener = updates.onUpdateEvent(() => {});
    try {
      await rejects(() => updates.configureUpdates({ checkIntervalSeconds: updates.MINIMUM_UPDATE_CHECK_INTERVAL_SECONDS - 1 }));
      await rejects(() => updates.clearSkippedUpdate(), "E_UNAVAILABLE");
    } finally { listener.remove(); }
  });
}
