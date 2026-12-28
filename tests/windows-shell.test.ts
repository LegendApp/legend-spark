import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import React, { act } from "react";
const require = createRequire(import.meta.url);
const { create } = require("react-test-renderer");

type Listener = (event: any) => void;
const { characters, focus, native, raw, sent } = vi.hoisted(() => {
  const listeners = () => { const all: Record<string, Listener[]> = {}; return { add(name: string, listener: Listener) { (all[name] ??= []).push(listener); return { remove() { all[name] = all[name].filter(item => item !== listener); } }; }, emit(name: string, event: unknown = {}) { for (const listener of all[name] ?? []) listener(event); }, count: (name: string) => all[name]?.length ?? 0 }; };
  const focus = new Map<string, string>(), characters = { current: ["", ""] };
  const rules = new Map<string, { rules: { key: string }[]; capture: boolean }>();
  const native = {
    appearance: {} as object, scheme: "light", modifiers: 0, monitoring: false, rules,
    getMissingFixes: vi.fn(() => "Left out"),
    getTheme: () => JSON.stringify(native.appearance),
    getModifiers: () => native.modifiers,
    getKeyCharacters: vi.fn(() => JSON.stringify(characters.current)),
    setKeyFocus: (windowId: string, name: string) => { focus.set(windowId, name); },
    monitorKeyboard: async (enabled: boolean) => { native.monitoring = enabled; },
    setKeyRules: async (id: string, json: string, capture: boolean) => { const value = JSON.parse(json); if (value.length || capture) rules.set(id, { rules: value, capture }); else rules.delete(id); },
  };
  return { characters, focus, native, raw: listeners(), sent: listeners() };
});
vi.mock("react-native", () => ({ Appearance: { addChangeListener: (listener: Listener) => sent.add("appearance", listener), getColorScheme: () => native.scheme }, NativeEventEmitter: class { addListener = sent.add; }, TurboModuleRegistry: { get: () => native }, codegenNativeComponent: (name: string) => name }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: raw.add } }));
const warn = vi.hoisted(() => vi.spyOn(console, "warn").mockImplementation(() => {}));

import { holdKeys, releaseKeys, takeKeys } from "../packages/windows-shell/src/core/keyFocus";
import { addKeyboardListener, claimKeys } from "../packages/windows-shell/src/core/keyboard";
import { nameKeys } from "../packages/windows-shell/src/core/keyNames";
import { modifierBits } from "../packages/windows-shell/src/core/modifiers";
import { describeTouches, watchPointer } from "../packages/windows-shell/src/core/mouse";
import { symbolDrawing, symbols } from "../packages/windows-shell/src/core/symbols";
import { defaultAppearance, opaque, platformColorNames, windowsColors } from "../packages/windows-shell/src/core/theme";
import { useWindowsTheme, WindowAppearanceContext, type WindowsTheme } from "../packages/windows-shell/src/theme";

const reported = [...warn.mock.calls];
native.appearance = defaultAppearance;
nameKeys();
describeTouches();
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { vi.restoreAllMocks(); });

test("what the native module left out is reported once", () => { expect(reported).toEqual([["Left out"]]); });

type RGB = [number, number, number];
const channels = (color: string): [RGB, number] => {
  const byte = (index: number) => parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
  return [[byte(0), byte(1), byte(2)], color.length === 9 ? byte(3) / 255 : 1];
};
const over = (front: string, back: RGB) => { const [color, alpha] = channels(front); return color.map((channel, index) => channel * alpha + back[index] * (1 - alpha)) as RGB; };
const luminance = (color: RGB) => color.map(channel => channel / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
function contrast(text: string, fill: string, window: string) {
  const back = over(fill, channels(window)[0]);
  const [high, low] = [luminance(over(text, back)), luminance(back)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}
const themes = { light: windowsColors(defaultAppearance), dark: windowsColors({ ...defaultAppearance, dark: true }), contrast: windowsColors({ ...defaultAppearance, highContrast: true }) };

test.each(Object.entries(themes))("text is readable in the %s theme", (_name, colors) => {
  for (const surface of [colors.window, colors.layer, colors.content, colors.flyout, colors.sidebar]) {
    expect(contrast(colors.text, surface, colors.window)).toBeGreaterThan(7);
    for (const text of [colors.textSecondary, colors.accentText, colors.critical]) expect(contrast(text, surface, colors.window)).toBeGreaterThan(4.5);
  }
  expect(contrast(colors.onAccent, colors.accent, colors.window)).toBeGreaterThan(4.5);
});

test("a contrast theme uses only the user's colors, and every platform color has one", () => {
  const { shadow: _shadow, smoke: _smoke, ...colors } = themes.contrast;
  expect(Object.values(defaultAppearance.system)).toEqual(expect.arrayContaining([...new Set(Object.values(colors))]));
  for (const token of Object.values(platformColorNames)) expect(themes.light[token]).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
  expect(opaque("#ffffff80", "#000000")).toBe("#808080");
});

test("a window's theme follows Windows and its own appearance, except in a contrast theme", async () => {
  let theme: WindowsTheme | undefined;
  const Probe = () => { theme = useWindowsTheme(); return null; };
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
  let rendered: any;
  await act(async () => { rendered = create(React.createElement(WindowAppearanceContext.Provider, { value: "dark" }, React.createElement(Probe))); });
  expect(theme).toMatchObject({ dark: true, colors: themes.dark });
  await act(async () => { rendered.update(React.createElement(Probe)); });
  expect(theme!.dark).toBe(false);
  native.scheme = "dark"; await act(async () => { sent.emit("appearance"); });
  expect(theme).toMatchObject({ dark: true, colors: themes.dark });
  native.appearance = { ...defaultAppearance, highContrast: true };
  await act(async () => { sent.emit("sparkWindowsTheme"); });
  expect(theme).toMatchObject({ dark: false, highContrast: true, transparency: false, colors: themes.contrast });
  await act(async () => { rendered.unmount(); });
});

test("only real SF Symbol names have a drawing", () => {
  const names = new Set([...readFileSync(require.resolve("sf-symbols-typescript/dist/index.d.ts"), "utf8").matchAll(/["']([a-z0-9.]+)["']/g)].map(match => match[1]));
  expect(Object.keys(symbols).filter(name => !names.has(name))).toEqual([]);
  expect(symbolDrawing("folder")).toBeDefined();
  for (const name of ["folder.badge.nonsense", "constructor"]) expect(symbolDrawing(name)).toBeUndefined();
});

test("the innermost control takes the keys, and only gives back its own", () => {
  const field = {}, button = {}, row = {}, event = { nativeEvent: {} };
  takeKeys("main", field, "text", event);
  takeKeys("main", row, "button", event);
  expect(focus.get("main")).toBe("text");
  takeKeys("main", button, "button", { nativeEvent: {} });
  releaseKeys("main", field);
  expect(focus.get("main")).toBe("button");
  const closeFirst = holdKeys("main"), closeSecond = holdKeys("main");
  closeFirst();
  expect(focus.get("main")).toBe("dialog");
  closeSecond();
  expect(focus.get("main")).toBe("button");
  releaseKeys("main", button);
  expect(focus.get("main")).toBe("other");
});

/** The event a control gets for a key that types `typed` by itself and with Shift. */
const pressed = (typed: [string, string], nativeEvent: { code: string; key: string; shiftKey: boolean }, name = "topKeyDown") => {
  characters.current = typed;
  native.getKeyCharacters.mockClear();
  raw.emit(name, { nativeEvent });
  return nativeEvent;
};

test("signs and digits are named after what the keyboard types", () => {
  expect(pressed(["/", "?"], { code: "Slash", key: "Unidentified", shiftKey: false })).toMatchObject({ key: "/", shortcutKey: "/" });
  expect(pressed(["/", "?"], { code: "Slash", key: "Unidentified", shiftKey: true })).toMatchObject({ key: "?", shortcutKey: "/" });
  expect(pressed(["-", "-"], { code: "NumpadSubtract", key: "Subtract", shiftKey: false })).toMatchObject({ key: "-" });
  expect(pressed(["<", ">"], { code: "Unidentified", key: "Unidentified", shiftKey: false }, "topKeyUp")).toMatchObject({ key: "<" });
  expect(pressed(["-", "6"], { code: "Digit6", key: "6", shiftKey: false })).toMatchObject({ key: "-", shortcutKey: "6" });
  const accent = { code: "BracketRight", key: "Unidentified", shiftKey: false };
  expect(pressed(["", ""], { ...accent })).toEqual(accent);
  for (const other of [{ code: "KeyA", key: "A", shiftKey: true }, { code: "Enter", key: "Enter", shiftKey: false }, { code: "Numpad1", key: "1", shiftKey: false }, { code: "NumLock", key: "NumLock", shiftKey: false }]) {
    expect(pressed(["x", "y"], { ...other })).toEqual(other);
    expect(native.getKeyCharacters).not.toHaveBeenCalled();
  }
});

test("touches name the mouse button, the modifier keys and their own time", () => {
  const touch = (name: string) => {
    const nativeEvent = { changedTouches: [{}], touches: [{}] };
    raw.emit(name, { nativeEvent });
    // A press starts with the first one. Told apart from the one it ends with, it would never end.
    expect(nativeEvent.touches[0]).toEqual(nativeEvent.changedTouches[0]);
    expect(nativeEvent).toMatchObject(nativeEvent.changedTouches[0]);
    return nativeEvent;
  };
  const press = (button: number) => watchPointer.onPointerDownCapture({ nativeEvent: { button } });
  press(2);
  expect(touch("topTouchStart")).toMatchObject({ button: 2 });
  press(-1);
  native.modifiers = modifierBits.control | modifierBits.shift;
  expect(touch("topTouchEnd")).toMatchObject({ altKey: false, button: 0, ctrlKey: true, metaKey: false, shiftKey: true });
  vi.spyOn(performance, "now").mockReturnValueOnce(5).mockReturnValueOnce(6);
  expect(touch("topTouchMove")).toMatchObject({ timestamp: 5 });
  expect(touch("topTouchMove")).toMatchObject({ timestamp: 6 });
});

const key = (event: object) => sent.emit("sparkWindowsKey", { captured: false, consumed: true, key: "s", keyCode: 1, modifiers: modifierBits.control, repeated: false, type: "down", windowId: "main", ...event });

test("claimed keys run one command, the app's before the menu's, and listeners hear their own windows", async () => {
  const calls: string[] = [];
  let handled = true;
  const menu = await claimKeys([], { dispatch: () => { calls.push("menu"); return true; }, order: "menus" });
  const app = await claimKeys([{ allowExtraModifiers: false, key: "s", modifiers: modifierBits.control }], { dispatch: () => { calls.push("app"); return handled; } });
  expect(native.monitoring).toBe(true);
  expect([...native.rules.values()].map(({ rules }) => rules.map(rule => rule.key))).toEqual([["s"]]);
  key({});
  key({ consumed: false });
  key({ captured: true });
  expect(calls).toEqual(["app"]);
  handled = false;
  key({});
  expect(calls).toEqual(["app", "app", "menu"]);

  const heard = vi.fn();
  const listener = await addKeyboardListener("up", heard, { windowIds: ["editor"] });
  key({ type: "up" });
  key({ type: "up", windowId: "editor" });
  key({ type: "up", windowId: "" });
  expect(heard).toHaveBeenCalledTimes(1);
  await app.update([]);
  expect(native.rules.size).toBe(0);
  await Promise.all([app.remove(), menu.remove(), listener.remove()]);
  expect(native.monitoring).toBe(false);
  expect(sent.count("sparkWindowsKey")).toBe(0);
  await expect(app.update([])).rejects.toMatchObject({ code: "E_CLOSED" });
});

test("keys that Windows refuses to give are not kept", async () => {
  vi.spyOn(native, "setKeyRules").mockRejectedValueOnce(new Error("Refused"));
  await expect(claimKeys([{ allowExtraModifiers: false, key: "s", modifiers: 0 }])).rejects.toThrow("Refused");
  expect(native.monitoring).toBe(false);
});
