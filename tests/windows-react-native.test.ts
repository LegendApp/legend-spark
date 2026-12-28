import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";
import React, { act, createElement as h, Fragment } from "react";
const require = createRequire(import.meta.url);
const { create } = require("react-test-renderer");

const { commands, focus, scrollTo } = vi.hoisted(() => ({ commands: vi.fn(), focus: vi.fn(), scrollTo: vi.fn() }));
vi.mock("react-native", () => ({
  Appearance: { addChangeListener() {} },
  NativeEventEmitter: class { addListener() { return { remove() {} }; } }, TurboModuleRegistry: { get: () => ({ getMissingFixes: () => "", setKeyFocus: focus }) },
  processColor: (color: string) => color.startsWith("#") ? parseInt(`ff${color.slice(1)}`, 16) : 0,
  StyleSheet: { create: (styles: unknown) => styles, flatten: function flatten(style: any): any { return Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || undefined; } },
  View: "View",
}));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Text/Text", () => ({ default: "NativeText" }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Text/TextAncestorContext", async () => ({ default: (await import("react")).createContext(false) }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Components/Pressable/Pressable", () => ({ default: "NativePressable" }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Components/ScrollView/ScrollView", () => ({ default: Object.assign((props: object) => h("NativeScrollView" as any, props), { Context: {} }) }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Components/TextInput/TextInput", () => ({ default: Object.assign((props: object) => h("NativeTextInput" as any, props), { State: {} }) }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Components/TextInput/WindowsTextInputNativeComponent", () => ({ Commands: { setTextAndSelection: commands }, default: "NativeTextInputView" }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/useMergeRefs", () => ({ default: (own: any, given: any) => (instance: unknown) => { own.current = instance; if (typeof given === "function") given(instance); else if (given) given.current = instance; } }));

import TextAncestorContext from "@legendapp/spark/react-native-windows/Libraries/Text/TextAncestorContext";
import { rowName } from "../packages/windows-shell/src/core/rowName";
import { boxStyle } from "../packages/windows-shell/src/react-native/boxStyle";
import { HiddenPane } from "../packages/windows-shell/src/react-native/HiddenPane";
import Pressable from "../packages/windows-shell/src/react-native/Pressable";
import ScrollView from "../packages/windows-shell/src/react-native/ScrollView";
import Text from "../packages/windows-shell/src/react-native/Text";
import TextInput from "../packages/windows-shell/src/react-native/TextInput";
import TextInputView from "../packages/windows-shell/src/react-native/TextInputView";
import { windowsFont } from "../packages/windows-shell/src/react-native/windowsFont";

const frames: (() => void)[] = [];
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames[id - 1] = () => {}; });
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); commands.mockClear(); focus.mockClear(); scrollTo.mockClear(); frames.length = 0; });

/** Renders it and gives the last props of the native view inside, each time they are asked for. */
async function render(element: React.ReactElement, native: string) {
  let rendered: any;
  await act(async () => { rendered = create(element, { createNodeMock: () => ({ scrollTo }) }); });
  return { props: () => rendered.root.findByType(native).props, all: (name: string) => rendered.root.findAllByType(name), update: (next: React.ReactElement) => act(async () => { rendered.update(next); }) };
}
const flat = (style: unknown): any => Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {};

test("Metro puts the replacements in place on Windows only, and gives them the originals", () => {
  const { withDesktop } = require("../packages/cli/src/metro.cjs");
  const root = path.resolve("tests/fixtures"), libraries = "/app/node_modules/react-native-windows/Libraries";
  const upstream = vi.fn((context: { originModulePath: string }, name: string) => ({ type: "sourceFile", filePath: name.startsWith("react-native-windows/") ? `/app/node_modules/${name}` : path.join(path.dirname(context.originModulePath), name) }));
  const { resolver } = withDesktop({ projectRoot: root }, { runtimes: false });
  const resolve = (name: string, platform: string, originModulePath = `${libraries}/index.js`) => resolver.resolveRequest({ originModulePath, resolveRequest: upstream }, name, platform).filePath;
  const replaced = { "Text/Text.windows.js": "Text", "Components/Pressable/Pressable.windows.js": "Pressable", "Components/ScrollView/ScrollView.windows.js": "ScrollView", "Components/TextInput/TextInput.windows.js": "TextInput", "Components/TextInput/WindowsTextInputNativeComponent.js": "TextInputView" };
  for (const [original, ours] of Object.entries(replaced)) {
    expect(resolve(`./${original}`, "macos")).toBe(`${libraries}/${original}`);
    expect(resolve(`./${original}`, "windows")).toBe(require.resolve(`../packages/windows-shell/src/react-native/${ours}.tsx`));
    expect(resolve(`@legendapp/spark/react-native-windows/Libraries/${original}`, "windows", "/elsewhere/spark/Text.tsx")).toBe(`${libraries}/${original}`);
    expect(upstream.mock.lastCall![0].originModulePath).toBe(path.join(root, "package.json"));
  }
  expect(resolve("./Text/Text.windows.js", "windows", "/app/src/index.js")).toBe("/app/src/Text/Text.windows.js");
});

test("text gets a font that Windows has", () => {
  expect(flat(windowsFont({ fontSize: 13 }))).toEqual({ fontFamily: "Segoe UI Variable Text", fontSize: 13 });
  expect(flat(windowsFont({ fontFamily: "Menlo, monospace" })).fontFamily).toBe("Cascadia Mono");
  expect(windowsFont({ fontFamily: "Bahnschrift" })).toEqual({ fontFamily: "Bahnschrift" });
  expect(windowsFont({ color: "red" }, true)).toEqual({ color: "red" });
  // Windows ends an app that draws text with a size of 0.
  for (const nested of [false, true]) expect(flat(windowsFont({ fontSize: 0 }, nested)).fontSize).toBeGreaterThan(0);
});

test("text without padding or a border needs no box", () => {
  for (const style of [{ color: "red", flex: 1 }, { borderWidth: 0, padding: 0 }, undefined]) expect(boxStyle(style)).toBeUndefined();
  expect(boxStyle([{ alignItems: "center", color: "red", fontSize: 14, textAlign: "right" }, { backgroundColor: "blue", flexGrow: 1, paddingHorizontal: 12, width: 80 }])).toEqual({
    box: { backgroundColor: "blue", flexGrow: 1, paddingHorizontal: 12, width: 80 },
    text: { alignItems: "center", color: "red", fontSize: 14, textAlign: "right" },
  });
  expect(boxStyle({ borderBottomWidth: 1, lineHeight: 20 })).toEqual({ box: { borderBottomWidth: 1 }, text: { lineHeight: 20 } });
});

test("text is drawn again when its width changes, and nested text keeps the font around it", async () => {
  const onLayout = vi.fn(), text = await render(h(Text, { onLayout }, "Hello"), "NativeText");
  const layout = (width: number) => act(async () => { text.props().onLayout({ nativeEvent: { layout: { width } } }); });
  const redrawn = () => "textShadowRadius" in flat(text.props().style);
  await layout(100);
  expect(redrawn()).toBe(false);
  await layout(80);
  expect(redrawn()).toBe(true);
  await layout(80);
  expect(redrawn()).toBe(true);
  expect(onLayout).toHaveBeenCalledTimes(3);
  // Text that changed without a layout event is as old as the rest once the width changes.
  await text.update(h(Text, { onLayout }, "Goodbye"));
  await layout(120);
  expect(redrawn()).toBe(false);
  const nested = await render(h(TextAncestorContext.Provider, { value: true }, h(Text, { style: { color: "red" } }, "Hello")), "NativeText");
  expect(nested.props().style).toEqual({ color: "red" });
});

test("what an app draws itself is named after its label, or its text", () => {
  const Row = (_props: { label: string; detail?: string }) => null;
  expect(rowName(h(Row, { detail: "main · 8", label: "garden" }))).toBe("garden, main · 8");
  expect(rowName(h("View", { accessibilityLabel: "a.ts, modified" }, h("Text", null, "a.ts")))).toBe("a.ts, modified");
  expect(rowName(h(Fragment, null, h("Text", null, "Draft"), h("View", null, h("Text", null, 12), null)))).toBe("Draft, 12");
  expect(rowName(h("Text", null, 3, " items"))).toBe("3 items");
  expect(rowName([h("Text", { key: "icon" }, "\ue74d"), h("Text", { key: "text" }, "Delete")])).toBe("Delete");
  expect(rowName(null)).toBe("");
});

test("Narrator can name and press a button, and Tab gives it its keys", async () => {
  const onPress = vi.fn(), button = await render(h(Pressable, { accessibilityState: { checked: true }, onPress }, h("Text", null, "Save")), "NativePressable");
  expect(button.props()).toMatchObject({ accessibilityActions: [{ name: "toggle" }], accessibilityLabel: "Save", onAccessibilityAction: onPress, onAccessibilityTap: onPress });
  button.props().onFocus({ nativeEvent: {} });
  button.props().onBlur({ nativeEvent: {} });
  expect(focus.mock.calls).toEqual([["main", "button"], ["main", "other"]]);
  await button.update(h(Pressable, { "aria-label": "Store", disabled: true, onPress }, h("Text", null, "Save")));
  expect(button.props()).toMatchObject({ accessibilityLabel: "Store", onAccessibilityTap: undefined });
});

test("a button takes the keyboard when the mouse goes down, before what a press opens", async () => {
  const onPressIn = vi.fn(), event = { currentTarget: { focus: vi.fn() } };
  const button = await render(h(Pressable, { onPressIn }), "NativePressable");
  expect(button.props().focusOnPress).toBe(false);
  button.props().onPressIn(event); expect(event.currentTarget.focus).toHaveBeenCalledTimes(1); expect(onPressIn).toHaveBeenCalledWith(event);
  await button.update(h(Pressable, { focusable: false, onPressIn })); button.props().onPressIn(event);
  expect(event.currentTarget.focus).toHaveBeenCalledTimes(1);
});

test("a scroll view shows a bar only when its content does not fit, and keeps its place in a hidden pane", async () => {
  const onScroll = vi.fn(), view = (hidden: boolean) => h(HiddenPane.Provider, { value: hidden }, h(ScrollView, { onScroll }));
  const scroll = await render(view(false), "NativeScrollView");
  const measure = async (height: number, contentHeight: number) => {
    await act(async () => { scroll.props().onLayout({ nativeEvent: { layout: { height, width: 100 } } }); scroll.props().onContentSizeChange(100, contentHeight); });
    await act(async () => { frames.splice(0).forEach(frame => frame()); });
  };
  expect(scroll.props().showsVerticalScrollIndicator).toBe(false);
  await measure(100, 50);
  expect(scroll.props().showsVerticalScrollIndicator).toBe(false);
  await measure(100, 500);
  expect(scroll.props().showsVerticalScrollIndicator).toBe(true);
  const nativeEvent = { contentOffset: { x: 0, y: 40 }, timestamp: 0 };
  scroll.props().onScroll({ nativeEvent });
  expect(onScroll.mock.lastCall![0].nativeEvent.timestamp).toBeGreaterThan(0);
  await scroll.update(view(true));
  await scroll.update(view(false));
  expect(scrollTo).toHaveBeenCalledWith({ animated: false, x: 0, y: 40 });
});

test("a field leaves room for its padding, and light text a dark color to be selected on", async () => {
  const field = await render(h(TextInput, { style: { color: "#ffffff", padding: 8 } }), "NativeTextInput");
  expect(flat(field.props().style)).toMatchObject({ backgroundColor: "#20202001", fontFamily: "Segoe UI Variable Text", paddingRight: 16 });
  await field.update(h(TextInput, { style: { backgroundColor: "#ffffff", color: "#000000" } }));
  expect(flat(field.props().style)).toMatchObject({ backgroundColor: "#ffffff" });
});

test("a field keeps quick typing, sends Enter after the last letter, and takes new text after it", async () => {
  const log: string[] = [];
  const props = (mostRecentEventCount: number, text: string) => ({ mostRecentEventCount, onChange: ({ nativeEvent }: any) => log.push(nativeEvent.text), onSubmitEditing: () => log.push(`sent with ${text}`), text, value: text });
  const field = await render(h(TextInputView, props(0, "")), "NativeTextInputView"), mountedWith = field.props().mostRecentEventCount;
  // The count of the first letter is 0, and with the same count the view would go back to the text it was mounted with.
  expect(mountedWith).toBeGreaterThan(1e6);
  commands.mockClear();
  field.props().onChange({ nativeEvent: { eventCount: 1, text: "a\rb" } });
  field.props().onSubmitEditing({ nativeEvent: { eventCount: 2, text: "a\rb" } });
  expect(log).toEqual(["a\nb"]);
  await field.update(h(TextInputView, props(1, "a\nb")));
  expect(log).toEqual(["a\nb", "sent with a\nb"]);
  expect(field.props().mostRecentEventCount).not.toBe(mountedWith);
  expect(commands).not.toHaveBeenCalled();
  await field.update(h(TextInputView, props(1, "")));
  expect(commands.mock.lastCall!.slice(1)).toEqual([2, "", -1, -1]);
});

test("a field with only a default value keeps what is typed", async () => {
  const props = (mostRecentEventCount: number) => ({ mostRecentEventCount, text: "First" });
  const field = await render(h(TextInputView, props(0)), "NativeTextInputView");
  field.props().onChange({ nativeEvent: { eventCount: 1, text: "First one" } });
  await field.update(h(TextInputView, props(1)));
  expect(commands).not.toHaveBeenCalled();
});
