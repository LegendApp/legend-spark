import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { act, createElement as h } from "react";
const { create } = createRequire(import.meta.url)("react-test-renderer");

vi.mock("react-native", () => import("./fixtures/react-native-windows"));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
vi.mock("../packages/desktop-shortcuts/src/keyboard-manager/NativeKeyboardManager", () => import("../packages/desktop-shortcuts/src/keyboard-manager/NativeKeyboardManager.windows"));
vi.mock("../packages/desktop-shortcuts/src/NativeDesktopShortcuts", () => import("../packages/desktop-shortcuts/src/NativeDesktopShortcuts.windows"));
vi.mock("../packages/commands/src/settings", () => import("../packages/commands/src/settings.windows"));

import { createHotkeyRouter, HotkeyBindingsSettingsContent, HotkeyCapture } from "../packages/desktop/shortcuts-commands";
import { addKeyboardListener, getKeyboardAvailability, KeyCodes, KeyText } from "../packages/desktop/shortcuts-keyboard";
import { registerShortcut } from "../packages/desktop/shortcuts";
import { claimKeys } from "../packages/windows-shell/src";
import { DeviceEventEmitter, shell } from "./fixtures/react-native-windows";

const { MODIFIER_CONTROL: ctrl, MODIFIER_SHIFT: shift, MODIFIER_CAPS_LOCK: capsLock } = KeyCodes;
const setKeyRules = vi.fn(), monitorKeyboard = vi.fn();
Object.assign(shell, { monitorKeyboard, setKeyRules });
/** What the native hook reports. It says that a key is consumed when anyone's rule has it. */
const key = (type: "down" | "up", event: object) => DeviceEventEmitter.emit("sparkWindowsKey", { type, key: "s", keyCode: KeyCodes.KEY_S, modifiers: ctrl, repeated: false, consumed: true, captured: false, windowId: "main", ...event });
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const rules = () => JSON.parse(setKeyRules.mock.lastCall![1]);
let rendered: any;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(async () => {
  if (rendered) await act(async () => { rendered.unmount(); rendered = undefined; });
  await flush(); vi.restoreAllMocks(); setKeyRules.mockReset(); monitorKeyboard.mockReset();
});

test("keyboard events are the shell's, with the names of a Windows keyboard", async () => {
  expect(getKeyboardAvailability()).toEqual({ available: true });
  expect([KeyText[KeyCodes.KEY_RETURN], KeyText[KeyCodes.KEY_DELETE], KeyText[KeyCodes.KEY_FORWARD_DELETE]]).toEqual(["Enter", "Backspace", "Delete"]);
  const down = vi.fn(), up = vi.fn();
  const handles = [await addKeyboardListener("down", down), await addKeyboardListener("up", up, { windowIds: ["other"] })];
  expect(monitorKeyboard.mock.calls).toEqual([[true]]);
  // A menu's key is not one that this API consumed.
  key("down", {}); key("up", { consumed: false }); key("up", { consumed: false, windowId: "other" });
  expect(down).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: "s", keyCode: KeyCodes.KEY_S, modifiers: ctrl, consumed: false, windowId: "main" }));
  expect(up).toHaveBeenCalledTimes(1);
  for (const handle of handles) await handle.remove();
  expect(monitorKeyboard).toHaveBeenLastCalledWith(false);
});

test("a routed command runs once, before a registered shortcut and a menu item with its key", async () => {
  const save = vi.fn(), shortcut = vi.fn(), menu = vi.fn(() => true), up = vi.fn();
  // They are here first, so only the order of their kinds puts the command before them.
  const other = await registerShortcut("CmdOrCtrl+S", shortcut);
  const menus = await claimKeys([{ key: "s", modifiers: ctrl, allowExtraModifiers: false }], { dispatch: menu, order: "menus" });
  const observer = await addKeyboardListener("up", up);
  const router = createHotkeyRouter();
  const registration = await router.register({ definitions: [{ id: "save", title: "Save", defaultBindings: ["CmdOrCtrl+S"] }], handlers: { save }, scope: { kind: "window", windowId: "main" } });
  expect(rules()).toEqual([expect.objectContaining({ key: "s", modifiers: ctrl, windowIds: ["main"] })]);
  key("down", { modifiers: ctrl | capsLock }); key("down", { repeated: true }); key("up", { consumed: false });
  expect(save).toHaveBeenCalledTimes(1); expect(shortcut).not.toHaveBeenCalled(); expect(menu).not.toHaveBeenCalled();
  expect(up).toHaveBeenLastCalledWith(expect.objectContaining({ consumed: true, captured: false }));
  // It is not this window's command elsewhere.
  key("down", { windowId: "other" }); expect(save).toHaveBeenCalledTimes(1); expect(shortcut).toHaveBeenCalledTimes(1);
  await registration.setEnabled(false); key("down", {}); expect(save).toHaveBeenCalledTimes(1); expect(shortcut).toHaveBeenCalledTimes(2);
  await registration.setEnabled(true); key("down", {}); expect(save).toHaveBeenCalledTimes(2);
  await registration.remove(); await other.remove(); key("down", {}); expect(menu).toHaveBeenCalledTimes(1);
  await menus.remove(); await observer.remove();
});

test("a field records the shortcut that is released, and Escape keeps the old one", async () => {
  const onChange = vi.fn(), onCaptureChange = vi.fn();
  await act(async () => { rendered = create(h(HotkeyCapture, { onCaptureChange, onChange, value: "CmdOrCtrl+S" })); });
  const field = () => rendered.root.findByType("Pressable").props;
  expect(field().accessibilityLabel).toBe("Ctrl + S");
  await act(async () => { field().onPress({ nativeEvent: {} }); }); await flush();
  expect(setKeyRules).toHaveBeenLastCalledWith(expect.any(String), "[]", true);
  expect(field()).toMatchObject({ accessibilityLabel: "Press keys...", accessibilityState: { selected: true } });
  await act(async () => { key("down", { captured: true, key: "", keyCode: 59 }); key("down", { captured: true, key: "k", keyCode: KeyCodes.KEY_K, modifiers: ctrl | shift }); });
  expect(field().accessibilityLabel).toBe("Ctrl + Shift + K"); expect(onChange).not.toHaveBeenCalled();
  await act(async () => { key("up", { consumed: false, key: "k", keyCode: KeyCodes.KEY_K }); }); await flush();
  expect(onChange).toHaveBeenCalledExactlyOnceWith("Ctrl+Shift+K"); expect(onCaptureChange.mock.calls).toEqual([[true], [false]]);
  expect(setKeyRules).toHaveBeenLastCalledWith(expect.any(String), "[]", false);
  await act(async () => { field().onPress({ nativeEvent: {} }); }); await flush();
  await act(async () => { key("down", { captured: true, key: "\u001b", keyCode: KeyCodes.KEY_ESCAPE, modifiers: 0 }); }); await flush();
  expect(onChange).toHaveBeenCalledTimes(1); expect(field().accessibilityLabel).toBe("Ctrl + S");
});

test("shortcut settings change, remove, add and reset the shortcuts of a command", async () => {
  const definitions = [{ id: "save", title: "Save", defaultBindings: ["CmdOrCtrl+S"] }, { id: "find", title: "Find", description: "In this file", defaultBindings: ["CmdOrCtrl+F"] }] as const;
  const onChange = vi.fn();
  const page = (props: object) => h(HotkeyBindingsSettingsContent<"save" | "find">, { definitions, onChange, values: { save: ["CmdOrCtrl+S", "F5"], find: ["CmdOrCtrl+S"] }, ...props });
  await act(async () => { rendered = create(page({})); });
  const texts = () => rendered.root.findAllByType("Text").map((node: any) => node.props.children);
  const button = (label: string) => rendered.root.findAll((node: any) => node.type === "Pressable" && node.props.accessibilityLabel === label)[0]?.props;
  const press = (label: string) => act(async () => { button(label).onPress({ nativeEvent: {} }); });
  expect(texts()).toEqual(expect.arrayContaining(["Shortcuts", "In this file", "Ctrl + S also triggers Find.", "Ctrl + S also triggers Save."]));
  await press("Remove Save shortcut F5"); expect(onChange).toHaveBeenLastCalledWith("save", ["CmdOrCtrl+S"]);
  await press("Restore Find default shortcut"); expect(onChange).toHaveBeenLastCalledWith("find", ["CmdOrCtrl+F"]);
  await press("Add Save shortcut"); expect(button("Add Save shortcut")).toBeUndefined(); await press("Cancel"); expect(button("Add Save shortcut")).toBeDefined();
  onChange.mockClear(); await press("Reset all"); expect(onChange.mock.calls).toEqual([["save", ["CmdOrCtrl+S"]], ["find", ["CmdOrCtrl+F"]]]);
  await act(async () => { rendered.update(page({ maxBindingsPerCommand: 1, showTitle: false, values: { save: [], find: ["CmdOrCtrl+F"] } })); });
  expect(texts()).not.toContain("Shortcuts"); expect(button("Add Save shortcut")).toBeUndefined(); expect(button("Click to record")).toBeDefined();
});
