import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { act, createElement as h } from "react";
const require = createRequire(import.meta.url);
const { create } = require("react-test-renderer");

vi.mock("react-native", () => import("./fixtures/react-native-windows"));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
vi.mock("@legendapp/spark-desktop-app/src/api", () => ({ getAppContext: async () => ({ name: "Notes", version: "2.1.0" }) }));
vi.mock("../packages/context-menu/src/NativeContextMenu", () => import("../packages/context-menu/src/NativeContextMenu.windows"));

import { showContextMenu } from "../packages/context-menu/src/index";
import { WindowSurface } from "../packages/windows-shell/src";
import { Image, nativeModules, shell } from "./fixtures/react-native-windows";

const menu = vi.fn(), native = vi.fn(), sizes = vi.fn(), front = { value: "main" };
Object.assign(shell, { findUsableWindow: (id: string) => id || front.value, getWindowAppearance: () => "dark", showMenu: menu });
Image.getSize = sizes;
nativeModules.NativeDesktopMessageDialog = { call: native };
// The Windows version also imports the native module that it stands in for, so it has to be loaded first.
const windows = await import("../packages/message-dialog/src/NativeDesktopMessageDialog.windows");
vi.doMock("../packages/message-dialog/src/NativeDesktopMessageDialog", () => windows);
const { getMessageDialogAvailability, showAboutPanel, showMessage, showPrompt } = await import("../packages/message-dialog/src/index");
let rendered: any;
const surface = (windowId: string) => h(WindowSurface, { children: null, windowId });
/** Starts a dialog and draws it. */
async function open<Result>(start: () => Promise<Result>) {
  let result!: Promise<Result>;
  await act(async () => { result = start(); await new Promise(resolve => setTimeout(resolve, 0)); });
  return { result };
}
const texts = () => rendered.root.findAllByType("Text").map((node: any) => node.props.children);
const buttons = () => rendered.root.findAll((node: any) => node.type === "Pressable" && node.props.accessibilityRole === "button").map((node: any) => node.props);
const press = (label: string) => act(async () => { buttons().find((button: any) => button.accessibilityLabel === label).onPress({ nativeEvent: {} }); });
const escape = () => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.accessibilityViewIsModal)[0].props.onKeyDown({ nativeEvent: { code: "Escape", key: "Escape" }, stopPropagation() {} }); });

beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
  await act(async () => { rendered = create(surface("main"), { createNodeMock: () => ({ focus() {} }) }); });
});
afterEach(async () => { await act(async () => { rendered.unmount(); }); vi.restoreAllMocks(); for (const mock of [menu, native, sizes]) mock.mockReset(); front.value = "main"; });

test("a context menu gives the chosen item", async () => {
  const items = [{ type: "action", id: "delete", label: "Delete", destructive: true }, { type: "separator" }, { type: "checkbox", id: "pin", label: "Pin", checked: false, disabled: true }] as const;
  menu.mockResolvedValue(JSON.stringify({ key: "delete" }));
  expect(await showContextMenu({ items, position: { x: 3, y: 4 }, windowId: "main" })).toEqual({ canceled: false, itemId: "delete" });
  expect(JSON.parse(menu.mock.calls[0][0])).toEqual({
    dark: true, windowId: "main", x: 3, y: 4,
    items: [{ enabled: true, key: "delete", label: "Delete", type: "action" }, { enabled: false, key: "separator:1", label: "", type: "separator" }, { checked: false, enabled: false, key: "pin", label: "Pin", type: "checkbox" }],
  });
  menu.mockResolvedValue(JSON.stringify({ canceled: true })); expect(await showContextMenu({ items, position: { x: 3, y: 4 }, windowId: "main" })).toEqual({ canceled: true });
  menu.mockRejectedValue(Object.assign(new Error("Window not found"), { code: "E_NOT_FOUND" }));
  await expect(showContextMenu({ items, position: { x: 3, y: 4 }, windowId: "gone" })).rejects.toMatchObject({ code: "E_NOT_FOUND" });
  menu.mockClear(); expect(await showContextMenu({ items: [], position: { x: 0, y: 0 }, windowId: "main" })).toEqual({ canceled: true }); expect(menu).not.toHaveBeenCalled();
});

test("a message is drawn in the front window, with the button that cancels at the end", async () => {
  const options = { buttons: [{ id: "cancel", label: "Cancel" }, { id: "discard", label: "Discard", destructive: true }, { id: "save", label: "Save" }], cancelButtonId: "cancel", checkbox: { label: "Don't ask again" }, defaultButtonId: "save", kind: "warning", message: "It has changes.", title: "Save it?" } as const;
  const first = await open(() => showMessage(options));
  expect(texts()).toEqual(expect.arrayContaining(["Save it?", "It has changes."]));
  expect(buttons().map((button: any) => button.accessibilityLabel)).toEqual(["Discard", "Save", "Cancel"]);
  await expect(showMessage({ title: "Another" })).rejects.toMatchObject({ code: "E_BUSY" });
  await act(async () => { rendered.root.findAll((node: any) => node.type === "Pressable" && node.props.accessibilityRole === "checkbox")[0].props.onPress({ nativeEvent: {} }); });
  await press("Save"); expect(await first.result).toEqual({ buttonId: "save", checked: true });
  const second = await open(() => showMessage(options)); await escape(); expect(await second.result).toEqual({ buttonId: "cancel", checked: false });
  const third = await open(() => showMessage({ title: "Done" })); await escape(); expect(await third.result).toEqual({ buttonId: null });
  expect(native).not.toHaveBeenCalled();
});

test("without a window that can draw it, a message is Windows' own and a prompt is an error", async () => {
  front.value = ""; native.mockResolvedValue(JSON.stringify({ button: 0, checked: false }));
  expect(await showMessage({ title: "Done" })).toEqual({ buttonId: "ok" });
  expect(await showMessage({ title: "Done", windowId: "plain" })).toEqual({ buttonId: "ok" });
  expect(native.mock.calls.map(([method, args]) => [method, JSON.parse(args).windowId])).toEqual([["show", undefined], ["show", "plain"]]);
  await expect(showPrompt({ title: "Name" })).rejects.toMatchObject({ code: "E_NOT_FOUND" });
  await expect(showAboutPanel()).rejects.toMatchObject({ code: "E_NOT_FOUND" });
});

test("a prompt gives its text, or that it was canceled", async () => {
  expect(getMessageDialogAvailability("prompt")).toEqual({ available: true });
  const options = { cancelLabel: "Back", confirmLabel: "Rename", defaultValue: "Untitled", placeholder: "Name", secure: true, title: "Rename it" };
  const field = () => rendered.root.findAll((node: any) => node.props.secureTextEntry !== undefined)[0].props;
  const first = await open(() => showPrompt(options));
  expect(field()).toMatchObject({ placeholder: "Name", secureTextEntry: true, value: "Untitled" });
  await act(async () => { field().onChangeText("Draft"); }); await press("Rename"); expect(await first.result).toEqual({ canceled: false, value: "Draft" });
  const second = await open(() => showPrompt(options)); await act(async () => { field().onSubmitEditing(); }); expect(await second.result).toEqual({ canceled: false, value: "Untitled" });
  const third = await open(() => showPrompt(options)); await press("Back"); expect(await third.result).toEqual({ canceled: true });
  const fourth = await open(() => showPrompt(options)); await escape(); expect(await fourth.result).toEqual({ canceled: true });
});

test("the About panel shows the app's own values, and another call replaces it", async () => {
  await (await open(() => showAboutPanel())).result;
  expect(texts()).toEqual(expect.arrayContaining(["Notes", "Version 2.1.0"]));
  sizes.mockResolvedValue({ height: 1, width: 1 });
  await (await open(() => showAboutPanel({ build: "7", credits: "Thanks", iconPath: "C:\\my icons\\#1.png", name: "Notes Beta" }))).result;
  expect(sizes).toHaveBeenCalledWith("file:///C:/my%20icons/%231.png");
  expect(texts()).toEqual(expect.arrayContaining(["Notes Beta", "Version 2.1.0 (7)", "Thanks"])); expect(texts()).not.toContain("Notes");
  await press("Close"); expect(texts()).toEqual([]);
  sizes.mockRejectedValue(new Error("No such file")); await expect(showAboutPanel({ iconPath: "C:\\gone.png" })).rejects.toMatchObject({ code: "E_NOT_FOUND" });
});
