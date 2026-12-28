import { createRequire } from "node:module";
import { beforeEach, expect, test, vi } from "vitest";

const documents = vi.hoisted(() => "/container/Documents");
type Button = { text: string; style?: string; isPreferred?: boolean; onPress(value?: string): void };
const mocks = vi.hoisted(() => {
  const listeners = () => {
    const values = new Set<(value: any) => void>();
    return { emit: (value: any) => values.forEach(listener => listener(value)), size: () => values.size, add: (listener: (value: any) => void) => { values.add(listener); return { remove: () => { values.delete(listener); } }; } };
  };
  return {
    alert: vi.fn(), prompt: vi.fn(), sheet: vi.fn(), modules: {} as Record<string, unknown>, launchUrl: null as string | null,
    device: listeners(), state: listeners(), url: listeners(), appearance: listeners(), dimensions: listeners(), pickDirectory: vi.fn(),
  };
});
vi.mock("react-native", () => ({
  Platform: { OS: "ios" }, TurboModuleRegistry: { get: () => null },
  Alert: { alert: mocks.alert, prompt: mocks.prompt }, ActionSheetIOS: { showActionSheetWithOptions: mocks.sheet },
  AppState: { currentState: "active", addEventListener: (_: string, listener: never) => mocks.state.add(listener) },
  Appearance: { addChangeListener: (listener: never) => mocks.appearance.add(listener) },
  Dimensions: { addEventListener: (_: string, listener: never) => mocks.dimensions.add(listener) },
  Linking: { getInitialURL: async () => mocks.launchUrl, addEventListener: (_: string, listener: never) => mocks.url.add(listener) },
  DeviceEventEmitter: { emit: (_: string, event: unknown) => mocks.device.emit(event) },
  NativeEventEmitter: class { constructor(private native: { addListener(name: string): void }) {} addListener(name: string, listener: never) { this.native.addListener(name); return mocks.device.add(listener); } },
}));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: (name: string) => mocks.modules[name] ?? null }));
vi.mock("expo-file-system", () => ({ Directory: { pickDirectoryAsync: mocks.pickDirectory } }));
vi.mock("../packages/desktop-app/src/ios/device", async () => {
  const { memoryFiles } = await import("./memory-files");
  const files = memoryFiles({ [`${documents}/Mine.md`]: "mine", "/container/Library/Caches/Picked.md": "picked", "/container/Library/Caches/Photo.png": "photo", "/other/A.md": "a", "/other/B.md": "b" });
  return {
    containerPath: () => "/container", documentsPath: () => documents, dataPath: () => "/container/Data", cachePath: () => "/container/Cache", temporaryPath: () => "/container/Temporary",
    trashPath: () => "/container/Trash", deviceFiles: files.provider, isPresent: (path: string) => files.paths().includes(path),
  };
});
// Metro picks these files on iOS.
vi.mock("../packages/desktop-app/src/native-app", () => import("../packages/desktop-app/src/native-app.ios"));
vi.mock("../packages/message-dialog/src/NativeDesktopMessageDialog", () => import("../packages/message-dialog/src/NativeDesktopMessageDialog.ios"));
vi.mock("../packages/context-menu/src/NativeContextMenu", () => import("../packages/context-menu/src/NativeContextMenu.ios"));
vi.mock("../packages/file-dialog/src/NativeFileDialog", () => import("../packages/file-dialog/src/NativeFileDialog.ios"));
vi.mock("../packages/system/src/NativeDesktopSystem", () => import("../packages/system/src/NativeDesktopSystem.ios"));
vi.mock("@legendapp/spark-file-system", () => import("../packages/file-system/src/index.ios"));

import { addAppListener, beforeQuit, getAppAvailability, getAppContext, quit } from "../packages/desktop-app/src/index";
import { subscribeToOpenRequests } from "../packages/desktop-app/src/open-requests";
import { isImportedCopy } from "../packages/desktop-app/src/ios/import";
import { getMessageDialogAvailability, confirm, showMessage, showPrompt } from "../packages/message-dialog/src/index";
import { getContextMenuAvailability, showContextMenu } from "../packages/context-menu/src/index";
import { getFileDialogAvailability, openFileDialog, saveFileDialog } from "../packages/file-dialog/src/index";
import { getSystemAvailability, getSystemInfo, onSystemEvent, preventSleep, setAppBadge } from "../packages/system/src/index";
import { registerFileProvider, type FileProvider } from "../packages/file-system/src/ios/provider";
import { clearRecentDocuments, getRecentDocuments, noteRecentDocument } from "../packages/documents/src/requests.ios";
import { deviceFiles } from "../packages/desktop-app/src/ios/device";
import { registerProcessProvider } from "../packages/processes/src/provider";
import { getProcessAvailability, resolveCommand, runCommand, spawn } from "../packages/processes/src/index.ios";

const press = (buttons: Button[], text: string, value?: string) => buttons.find(button => button.text === text)!.onPress(value);
const unsupported = expect.objectContaining({ code: "E_UNSUPPORTED_PLATFORM" });
beforeEach(() => { vi.clearAllMocks(); mocks.modules = {}; vi.stubGlobal("__DEV__", false); });

test("message dialogs become alerts, and what an alert lacks is reported", async () => {
  expect([undefined, "prompt", "checkbox", "aboutPanel"].map(feature => getMessageDialogAvailability(feature as never).available)).toEqual([true, true, false, false]);
  mocks.alert.mockImplementationOnce((_title, _message, buttons: Button[]) => {
    expect(buttons.map(({ text, style, isPreferred }) => ({ text, style, isPreferred }))).toEqual([{ text: "Cancel", style: "cancel", isPreferred: false }, { text: "Go", style: "default", isPreferred: true }]);
    press(buttons, "Go");
  });
  expect(await confirm("Really?", { confirmLabel: "Go" })).toBe(true);
  mocks.alert.mockImplementationOnce((_title, _message, buttons: Button[]) => {
    expect(buttons.map(({ style }) => style)).toEqual(["cancel", "destructive"]);
    press(buttons, "Delete");
  });
  expect(await confirm("Delete it?", { confirmLabel: "Delete", destructive: true })).toBe(true);
  await expect(showMessage({ title: "Again?", checkbox: { label: "Never ask" } })).rejects.toEqual(unsupported);
  expect(mocks.alert).toHaveBeenCalledTimes(2);
});
test("a prompt returns its text or its cancellation", async () => {
  mocks.prompt.mockImplementationOnce((_title, message, buttons: Button[], type, value) => { expect([message, type, value]).toEqual(["Name", "secure-text", "a"]); press(buttons, "OK", "b"); });
  expect(await showPrompt({ title: "Rename", placeholder: "Name", defaultValue: "a", secure: true })).toEqual({ canceled: false, value: "b" });
  mocks.prompt.mockImplementationOnce((_title, _message, buttons: Button[]) => press(buttons, "Cancel", "b"));
  expect(await showPrompt({ title: "Rename" })).toEqual({ canceled: true });
});
test("a context menu becomes an action sheet with Cancel last", async () => {
  expect(getContextMenuAvailability()).toEqual({ available: true });
  const items = [{ type: "action", id: "open", label: "Open" }, { type: "separator" }, { type: "action", id: "secret", label: "Secret", hidden: true },
    { type: "checkbox", id: "wrap", label: "Wrap", checked: true }, { type: "action", id: "delete", label: "Delete", disabled: true, destructive: true }] as const;
  const show = () => showContextMenu({ items, windowId: "main", position: { x: 0, y: 0 } });
  mocks.sheet.mockImplementationOnce((options, done) => {
    expect(options).toEqual({ options: ["Open", "✓ Wrap", "Delete", "Cancel"], cancelButtonIndex: 3, destructiveButtonIndex: [2], disabledButtonIndices: [2] });
    done(1);
  });
  expect(await show()).toEqual({ canceled: false, itemId: "wrap" });
  mocks.sheet.mockImplementationOnce((options, done) => done(options.cancelButtonIndex));
  expect(await show()).toEqual({ canceled: true });
});

test("picked files are copied into Documents, and only the right kind", async () => {
  const picker = createRequire(new URL("../packages/file-dialog/src/index.ts", import.meta.url));
  const getDocumentAsync = vi.fn();
  picker.cache[picker.resolve("expo-document-picker")] = { exports: { getDocumentAsync } } as never;
  const asset = (name: string) => ({ name, uri: `file:///container/Library/Caches/${name}` });
  const filters = [{ extensions: ["md"] }];
  getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [asset("Picked.md"), asset("Photo.png")] });
  expect(await openFileDialog({ filters, multiple: true })).toEqual({ canceled: false, paths: [`${documents}/Picked.md`] });
  expect(getDocumentAsync).toHaveBeenCalledWith({ type: ["*/*"], multiple: true, copyToCacheDirectory: true });
  expect([isImportedCopy(`${documents}/Picked.md`), isImportedCopy(`${documents}/Mine.md`)]).toEqual([true, false]);
  getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [asset("Photo.png")] });
  mocks.alert.mockImplementationOnce((_title, message, buttons: Button[]) => { expect(message).toBe("Choose a file that ends in .md."); press(buttons, "OK"); });
  expect(await openFileDialog({ filters })).toEqual({ canceled: true });
  mocks.pickDirectory.mockRejectedValueOnce(Object.assign(new Error("canceled"), { code: "ERR_FILE_PICKING_CANCELLED" }));
  expect(await openFileDialog({ selection: "directories" })).toEqual({ canceled: true });
  expect(getFileDialogAvailability("accessory")).toEqual({ available: false, reason: "unsupported-platform" });
  await expect(openFileDialog({ accessory: [{ type: "checkbox", id: "a", label: "A" }] })).rejects.toMatchObject({ code: "E_UNSUPPORTED_OPTION" });
});
test("saving asks for a name, and again before it replaces a file", async () => {
  mocks.prompt.mockImplementationOnce((_title, _message, buttons: Button[], _type, value) => { expect(value).toBe("Notes.md"); press(buttons, "Save", "Mine"); })
    .mockImplementationOnce((_title, _message, buttons: Button[], _type, value) => { expect(value).toBe("Mine.md"); press(buttons, "Save", "a/b"); });
  mocks.alert.mockImplementationOnce((title, _message, buttons: Button[]) => { expect(title).toBe("“Mine.md” Already Exists"); press(buttons, "Cancel"); });
  expect(await saveFileDialog({ defaultName: "Notes", filters: [{ extensions: ["md"] }] })).toEqual({ canceled: false, path: `${documents}/a-b.md` });
  mocks.prompt.mockImplementationOnce((_title, _message, buttons: Button[]) => press(buttons, "Cancel"));
  expect(await saveFileDialog()).toEqual({ canceled: true });
});

test("the app reports its bundle and state, and refuses what iOS decides itself", async () => {
  expect(getAppAvailability()).toEqual({ available: true });
  await expect(getAppContext()).rejects.toMatchObject({ code: "E_MODULE_UNAVAILABLE" });
  mocks.modules.ExpoApplication = { applicationId: "com.example.demo", applicationName: "Demo", nativeApplicationVersion: "1.2" };
  expect(await getAppContext()).toMatchObject({ projectId: "com.example.demo", name: "Demo", version: "1.2", runtime: { mode: "release" } });
  const seen: string[] = [];
  const subscriptions = [addAppListener("activate", event => seen.push(event.type)), addAppListener("deactivate", event => seen.push(event.type))];
  for (const state of ["inactive", "background", "active"]) mocks.state.emit(state);
  expect(seen).toEqual(["deactivate", "activate"]);
  subscriptions.forEach(subscription => subscription.remove());
  await expect(quit()).rejects.toEqual(unsupported);
  await expect(beforeQuit(() => true)).rejects.toEqual(unsupported);
});
test("open requests arrive once, in order, and wait for late subscribers", async () => {
  mocks.launchUrl = "file:///other/A.md";
  const first: object[] = [], late: object[] = [];
  const subscription = await subscribeToOpenRequests(event => first.push(event));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const url of ["file:///other/A.md", "demo://b", "file:///other/Missing.md", "file:///other/B.md"]) mocks.url.emit({ url });
  await vi.waitFor(() => expect(first).toHaveLength(4));
  expect(first).toEqual([{ type: "file", path: `${documents}/A.md` }, { type: "url", url: "demo://b" }, { type: "file", path: "/other/Missing.md" }, { type: "file", path: `${documents}/B.md` }].map(event => ({ ...event, id: expect.any(String) })));
  expect(error).toHaveBeenCalledTimes(1);
  const second = await subscribeToOpenRequests(event => late.push(event));
  expect(late).toEqual(first);
  subscription.remove(); second.remove(); error.mockRestore();
});
test("recent documents are stored without the container and drop removed files", async () => {
  await clearRecentDocuments();
  await noteRecentDocument(`${documents}/Mine.md`); await noteRecentDocument("/gone.md"); await noteRecentDocument(`file://${documents}/A.md`); await noteRecentDocument(`${documents}/Mine.md`);
  expect(await getRecentDocuments()).toEqual([{ path: `${documents}/Mine.md`, name: "Mine.md" }, { path: `${documents}/A.md`, name: "A.md" }]);
  expect(JSON.parse(await deviceFiles.readText("/container/Data/recent-documents.json"))).toEqual(["sandbox:/Documents/Mine.md", "sandbox:/Documents/A.md", "/gone.md"]);
});

test("recent documents of a provider are listed without waiting for it", async () => {
  await clearRecentDocuments();
  const stat = vi.fn(() => new Promise<never>(() => {}));
  const registration = registerFileProvider("far", { stat } as unknown as FileProvider);
  await noteRecentDocument("far:///Notes.md");
  expect(await getRecentDocuments()).toEqual([{ path: "far:///Notes.md", name: "Notes.md" }]);
  expect(stat).not.toHaveBeenCalled();
  registration.remove();
});

test("system events and display sleep work, and the rest of the system API rejects", async () => {
  expect([getSystemAvailability().available, getSystemAvailability("appBadge").available]).toEqual([true, false]);
  const seen: string[] = [];
  const one = await onSystemEvent(event => seen.push(event.type)), two = await onSystemEvent(() => {});
  mocks.appearance.emit({}); mocks.dimensions.emit({});
  expect(seen).toEqual(["appearanceChanged", "displaysChanged"]);
  await one.remove(); expect(mocks.appearance.size()).toBe(1);
  await two.remove(); expect(mocks.appearance.size()).toBe(0);
  await expect(preventSleep({ reason: "Show" })).rejects.toMatchObject({ code: "E_MODULE_UNAVAILABLE" });
  const keepAwake = mocks.modules.ExpoKeepAwake = { activate: vi.fn(async () => true), deactivate: vi.fn(async () => true) };
  await (await preventSleep({ reason: "Show" })).remove();
  expect(keepAwake.deactivate.mock.calls).toEqual(keepAwake.activate.mock.calls);
  await expect(preventSleep({ reason: "Show", kind: "system" })).rejects.toMatchObject({ code: "E_UNSUPPORTED_OPTION" });
  await expect(getSystemInfo()).rejects.toEqual(unsupported);
  await expect(setAppBadge("1")).rejects.toEqual(unsupported);
});
test("processes need a registered provider", async () => {
  const target = { type: "command", name: "git" } as const;
  expect(getProcessAvailability()).toEqual({ available: false, reason: "host-restriction" });
  for (const call of [() => runCommand({ target }), () => spawn({ target }), () => resolveCommand("git")]) await expect(call()).rejects.toMatchObject({ code: "E_UNAVAILABLE" });
  const terminate = vi.fn(async () => {}), result = {} as never;
  const run = vi.fn(async () => ({ id: "1", exited: Promise.resolve(result), write: async () => {}, closeInput: async () => {}, resize: async () => {}, terminate }));
  const provider = { resolveCommand: async (name: string) => `/usr/bin/${name}`, spawn: run };
  const registration = registerProcessProvider(provider);
  expect(() => registerProcessProvider(provider)).toThrow(expect.objectContaining({ code: "E_ALREADY_EXISTS" }));
  expect(await resolveCommand("git")).toBe("/usr/bin/git");
  expect(await runCommand({ target })).toBe(result);
  run.mockResolvedValueOnce({ ...(await run()), closeInput: async () => { throw new Error("lost"); } });
  await expect(runCommand({ target })).rejects.toThrow("lost");
  expect(terminate).toHaveBeenCalledTimes(1);
  await expect(runCommand({ target, signal: AbortSignal.abort() })).rejects.toMatchObject({ code: "E_ABORTED" });
  registration.remove();
  expect(getProcessAvailability().available).toBe(false);
});
