import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import React, { act, createElement as h, createRef } from "react";
const require = createRequire(import.meta.url);
const { create } = require("react-test-renderer");

const { menu, modifiers, system, windowDark } = vi.hoisted(() => ({ menu: vi.fn(), modifiers: { value: 0 }, system: { value: {} as object }, windowDark: { value: "" } }));
vi.mock("react-native", () => {
  const flatten = (style: any): any => Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || undefined;
  class Value { constructor(public value: number) {} setValue(value: number) { this.value = value; } interpolate() { return 0; } }
  const animation = { start() {}, stop() {} };
  return {
    ActivityIndicator: "ActivityIndicator", Image: "Image", Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", TextInput: "TextInput", View: "View",
    Animated: { View: "View", Value, loop: () => animation, timing: () => animation },
    Appearance: { addChangeListener: () => ({ remove() {} }), getColorScheme: () => "light" },
    AppRegistry: { setWrapperComponentProvider() {} }, Easing: {}, PanResponder: { create: () => ({ panHandlers: {} }) }, Platform: { OS: "windows" },
    codegenNativeComponent: (name: string) => name, NativeEventEmitter: class { addListener() { return { remove() {} }; } },
    StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles, flatten, hairlineWidth: 1 }, UIManager: { hasViewManagerConfig: () => true },
    TurboModuleRegistry: { get: (name: string) => name === "SparkWindowsShell" ? { getMissingFixes: () => "", getModifiers: () => modifiers.value, getTheme: () => JSON.stringify(system.value), getWindowAppearance: () => windowDark.value, setKeyFocus() {}, showMenu: menu } : null },
  };
});
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
vi.mock("@legendapp/spark-drag-drop", () => ({ DragDropView: "DragDropView" }));

import * as Ui from "../packages/ui/src/index.windows";
import { Popover } from "../packages/ui/src/popover/index.windows";
import { ProgressIndicator } from "../packages/ui/src/progress/index.windows";
import { SFSymbol } from "../packages/ui/src/sf-symbol/index.windows";
import { Sheet } from "../packages/ui/src/sheet/index.windows";
import { Sidebar, SidebarItem } from "../packages/ui/src/sidebar/index.windows";
import { SidebarSplitView } from "../packages/ui/src/appkit-split-view/index.windows";
import { SplitView } from "../packages/ui/src/appkit-split-view/SplitView.windows";
import { SwipeActions } from "../packages/ui/src/swipe-actions/index.windows";
import { Table, type TableProps } from "../packages/ui/src/table/index.windows";
import { presentDialog, useWindowsTheme, WindowSurface } from "../packages/windows-shell/src";
import { defaultAppearance } from "../packages/windows-shell/src/core/theme";
import * as Elsewhere from "../packages/windows-shell/src/public";
import * as OnWindows from "../packages/windows-shell/src/public.windows";

system.value = defaultAppearance;
const LegendList = ({ data, renderItem }: any) => h("List" as any, null, data.map((item: any, index: number) => h("Row" as any, { key: item.id }, renderItem({ index, item }))));
// The optional packages come through `require`, which `vi.mock` does not reach.
require.cache[require.resolve("@legendapp/list/react-native")] = { exports: { LegendList } } as never;
let rendered: any;
const target = { blur: vi.fn(), focus: vi.fn(), measureInWindow: vi.fn((callback: Function) => callback(1, 2, 300, 200)) };
async function mount(element: React.ReactElement) { await act(async () => { rendered = create(element, { createNodeMock: () => target }); }); }
const update = (element: React.ReactElement) => act(async () => { rendered.update(element); });
const role = (name: string) => rendered.root.findAll((node: any) => typeof node.type === "string" && node.props.accessibilityRole === name).map((node: any) => node.props);
const texts = () => rendered.root.findAllByType("Text").map((node: any) => node.props.children);
const press = (props: any) => act(async () => { props.onPress({ nativeEvent: { pageX: 0, pageY: 0 } }); });
const error = (code: string) => expect.objectContaining({ code });
const options = [{ label: "One", value: "one" }, { label: "Two", value: "two" }];

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(async () => { if (rendered) await act(async () => { rendered.unmount(); rendered = undefined; }); vi.restoreAllMocks(); menu.mockReset(); modifiers.value = 0; windowDark.value = ""; });

test("every control is available, and an unknown kind is an error", () => {
  for (const kind of ["button", "text-input", "select", "segmented-control", "checkbox", "radio-group", "switch"] as const) expect(Ui.getControlAvailability(kind)).toEqual({ available: true });
  expect(() => Ui.getControlAvailability("menu" as never)).toThrow(error("E_INVALID_ARGUMENT"));
});

test("a button has a name, does nothing while disabled, and reports a symbol without an icon", async () => {
  const onPress = vi.fn(), onError = vi.fn(), ref = createRef<Ui.ControlRef>();
  await mount(h(Ui.Button, { children: "Save", onError, onPress, ref, symbol: "folder" }));
  const [button] = role("button");
  expect(button).toMatchObject({ accessibilityLabel: "Save", disabled: false });
  await press(button); expect(onPress).toHaveBeenCalledExactlyOnceWith(); expect(onError).not.toHaveBeenCalled();
  const measured = vi.fn(); ref.current!.measureInWindow(measured); expect(measured).toHaveBeenCalledWith(1, 2, 300, 200);
  await update(h(Ui.Button, { children: "Save", disabled: true, onError, onPress, ref, symbol: "no.such.symbol" }));
  await press(role("button")[0]); expect(onPress).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledExactlyOnceWith(error("E_NOT_FOUND"));
  await update(h(Ui.Button, { children: "Details", expanded: true, variant: "disclosure" }));
  expect(role("button")[0]).toMatchObject({ accessibilityLabel: "Details", accessibilityState: { expanded: true } }); expect(texts()).not.toContain("Details");
  await expect(mount(h(Ui.Button, { children: "" }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("the choices are controlled and validated", async () => {
  const onValueChange = vi.fn();
  await mount(h(Ui.Checkbox, { children: "Amend", onValueChange, value: false }));
  await press(role("checkbox")[0]); expect(onValueChange).toHaveBeenLastCalledWith(true); expect(role("checkbox")[0].accessibilityState.checked).toBe(false);
  await mount(h(Ui.Switch, { accessibilityLabel: "Wrap", onValueChange, value: true }));
  await press(role("switch")[0]); expect(onValueChange).toHaveBeenLastCalledWith(false);
  await mount(h(Ui.RadioGroup, { onValueChange, options, value: "one" }));
  expect(role("radio").map((props: any) => [props.accessibilityLabel, props.accessibilityState.checked, props.focusable])).toEqual([["One", true, true], ["Two", false, false]]);
  await press(role("radio")[1]); expect(onValueChange).toHaveBeenLastCalledWith("two");
  await mount(h(Ui.SegmentedControl, { onValueChange, options, value: "two" }));
  await press(role("tab")[0]); expect(onValueChange).toHaveBeenLastCalledWith("one");
  expect(onValueChange).toHaveBeenCalledTimes(4);
  await expect(mount(h(Ui.Select, { onValueChange, options, value: "three" }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("a select opens a menu of its options and reports the one that was chosen", async () => {
  const onValueChange = vi.fn(), onError = vi.fn();
  menu.mockResolvedValue(JSON.stringify({ key: "1" }));
  await mount(h(Ui.Select, { onError, onValueChange, options, value: "one" }));
  await press(role("combobox")[0]); await act(async () => { await vi.waitFor(() => expect(onValueChange).toHaveBeenCalledWith("two")); });
  expect(JSON.parse(menu.mock.lastCall![0]).items.map(({ checked, label }: any) => [label, checked])).toEqual([["One", true], ["Two", false]]);
  menu.mockRejectedValue(new Error("No menu"));
  await press(role("combobox")[0]); await act(async () => { await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(error("E_NATIVE"))); });
});

test("a text input keeps its own text, keeps its limits and moves focus with its ref", async () => {
  const onChangeText = vi.fn(), onSubmitEditing = vi.fn(), ref = createRef<Ui.TextInputRef>();
  const input = () => rendered.root.findByType("TextInput").props;
  await mount(h(Ui.TextInput, { defaultValue: "a", onChangeText, onSubmitEditing, ref }));
  await act(async () => { input().onChangeText("ab"); }); expect(input().value).toBe("ab"); expect(onChangeText).toHaveBeenLastCalledWith("ab");
  input().onSubmitEditing({ nativeEvent: {} }); expect(onSubmitEditing).toHaveBeenCalledExactlyOnceWith();
  ref.current!.focus(); ref.current!.blur(); expect(target.focus).toHaveBeenCalled(); expect(target.blur).toHaveBeenCalled();
  await mount(h(Ui.TextInput, { maxLength: 0, onChangeText, value: "abc" }));
  input().onChangeText("abcd"); expect(onChangeText).toHaveBeenCalledTimes(1); input().onChangeText("ab"); expect(onChangeText).toHaveBeenLastCalledWith("ab");
  await expect(mount(h(Ui.TextInput, { macos: { showFocusRing: false }, value: "" }))).rejects.toMatchObject({ code: "E_UNSUPPORTED_OPTION" });
});

test("symbols and progress check their options", async () => {
  const onError = vi.fn();
  await mount(h(SFSymbol, { name: "no.such.symbol", onError })); expect(onError).toHaveBeenCalledWith(error("E_NOT_FOUND"));
  await mount(h(ProgressIndicator, { value: 0.25 })); expect(role("progressbar")[0].accessibilityValue).toEqual({ max: 100, min: 0, now: 25 });
  await expect(mount(h(ProgressIndicator, { size: "mini" }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("the surface around a popover or sheet draws it, and without one it is an error", async () => {
  const onError = vi.fn(), onCancel = vi.fn(), onClose = vi.fn();
  const views = (shown: boolean) => [h(Popover, { children: h("Anchor" as any), content: h("Content" as any), key: "popover", onClose, onError, visible: shown }), h(Sheet, { children: h("Form" as any), key: "sheet", onCancel, onError, visible: shown })];
  await mount(h(React.Fragment, null, views(true)));
  expect(onError.mock.calls).toEqual([[error("E_UNAVAILABLE")], [error("E_UNAVAILABLE")]]); expect(rendered.root.findAllByType("Anchor")).toHaveLength(1);
  await mount(h(WindowSurface, { children: views(true), windowId: "main" }));
  const [content] = rendered.root.findAllByType("Content"), [form] = rendered.root.findAllByType("Form");
  expect(content).toBeDefined(); expect(form).toBeDefined();
  // Only the sheet on top can be used, also by Narrator.
  expect(rendered.root.findAll((node: any) => node.type === "View" && node.props.importantForAccessibility).map((node: any) => node.props.importantForAccessibility)).toEqual(["no-hide-descendants", "no-hide-descendants", "auto"]);
  const escape = rendered.root.findAll((node: any) => typeof node.type === "string" && node.props.keyDownEvents?.some(({ code }: any) => code === "Escape"));
  for (const { props } of escape) props.onKeyDown({ nativeEvent: { key: "Escape" } });
  expect(onClose).toHaveBeenCalledTimes(1); expect(onCancel).toHaveBeenCalledTimes(1);
  await update(h(WindowSurface, { children: views(false), windowId: "main" }));
  expect(rendered.root.findAllByType("Content")).toHaveLength(0); expect(rendered.root.findAllByType("Form")).toHaveLength(0);
});

test("a dialog opened from code gives its result, or that it was canceled when the window closes", async () => {
  await expect(presentDialog("main", "canceled", () => null)).rejects.toMatchObject({ code: "E_UNAVAILABLE" });
  await mount(h(WindowSurface, { children: null, windowId: "main" }));
  let first!: Promise<string>, second!: Promise<string>;
  await act(async () => { first = presentDialog("main", "canceled", (close) => h("Dialog" as any, { close })); });
  await act(async () => { rendered.root.findByType("Dialog").props.close("saved"); }); await expect(first).resolves.toBe("saved");
  expect(rendered.root.findAllByType("Dialog")).toHaveLength(0);
  await act(async () => { second = presentDialog("main", "canceled", () => null); });
  await act(async () => { rendered.unmount(); rendered = undefined; }); await expect(second).resolves.toBe("canceled");
});

test("a window with its own appearance gives its content those colors", async () => {
  const Theme = () => { const { colors, dark } = useWindowsTheme(); return h("Theme" as any, { dark, text: colors.text }); };
  windowDark.value = "dark"; await mount(h(WindowSurface, { children: h(Theme), windowId: "tools" }));
  expect(rendered.root.findByType("Theme").props.dark).toBe(true); expect(rendered.root.findByType("SparkWindowThemeView").props).toMatchObject({ dark: true, windowId: "tools" });
});

test("a sidebar selects, nests and opens rows, and takes files", async () => {
  const onSelectionChange = vi.fn(), onExpandedChange = vi.fn(), onFileDrop = vi.fn(), onRowKeyDown = vi.fn();
  const items = [{ children: [{ id: "C:\\docs\\a.txt", label: "a.txt" }], id: "docs", label: "Docs" }, { id: "end", label: "End" }];
  const props = { items, onExpandedChange, onSelectionChange, selectedId: "docs", windows: { onRowKeyDown } };
  await mount(h(Sidebar, props));
  const rows = () => role("menuitem");
  expect(rows().map((row: any) => [row.accessibilityLabel, row.accessibilityState.selected, row.accessibilityState.expanded])).toEqual([["Docs", true, true], ["a.txt", false, undefined], ["End", false, undefined]]);
  await press(rows()[2]); expect(onSelectionChange).toHaveBeenLastCalledWith({ id: "end", ids: ["end"] });
  const key = (name: string) => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onKeyDown)[0].props.onKeyDown({ nativeEvent: { key: name } }); });
  await update(h(Sidebar, { ...props, collapsedIds: [] }));
  await act(async () => { rows()[0].onFocus({ nativeEvent: {} }); });
  await key("F2"); expect(onRowKeyDown).toHaveBeenCalledWith({ id: "docs", key: "F2" });
  await key("ArrowLeft"); expect(onExpandedChange).toHaveBeenLastCalledWith({ expanded: false, id: "docs" }); expect(rows()).toHaveLength(2);
  await update(h(Sidebar, { ...props, collapsedIds: ["end"], onFileDrop }));
  const drops = rendered.root.findAllByType("DragDropView").map((node: any) => node.props);
  expect(drops.map(({ source }: any) => source)).toEqual([undefined, { files: ["C:\\docs\\a.txt"] }, undefined]);
  modifiers.value = 2; await act(async () => { drops[0].onDrop({ files: ["C:\\b.txt"] }); });
  expect(onFileDrop).toHaveBeenCalledWith({ duplicate: expect.any(Boolean), id: "docs", paths: ["C:\\b.txt"] });
  await expect(mount(h(Sidebar, { ...props, selectedId: "gone" }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
  await expect(mount(h(Sidebar, { ...props, windows: { other: 1 } as never }))).rejects.toMatchObject({ code: "E_UNSUPPORTED_OPTION" });
  await mount(h(Sidebar, { children: h(SidebarItem, { children: h("Text" as any, null, "Inbox"), id: "inbox" }), onSelectionChange, selectedId: null }));
  expect(rows()[0].accessibilityLabel).toBe("Inbox");
});

test("a table selects rows, moves between them with the keyboard and opens one with a double click or Enter", async () => {
  const onSelectionChange = vi.fn(), onDoubleClick = vi.fn();
  const props: TableProps = { columns: [{ id: "name", title: "Name" }, { id: "size", title: "Size", width: 80 }], onDoubleClick, onSelectionChange, rows: [{ id: "a", values: { name: "A", size: "1" } }, { id: "b", values: { name: "B" } }], selectedId: "a" };
  const rows = () => rendered.root.findAll((node: any) => node.type === "Pressable" && node.props.role === "listitem").map((node: any) => node.props);
  const key = (nativeEvent: object) => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onKeyDown)[0].props.onKeyDown({ nativeEvent }); });
  await mount(h(Table, props));
  expect(rows().map((row: any) => row.accessibilityLabel)).toEqual(["A, 1", "B"]);
  await press(rows()[1]); expect(onSelectionChange).toHaveBeenCalledWith({ id: "b", ids: ["b"] });
  await press(rows()[1]); expect(onDoubleClick).toHaveBeenCalledWith({ id: "b" });
  await key({ ctrlKey: true, key: "a" }); expect(onSelectionChange).toHaveBeenCalledTimes(1);
  // The list around the rows would scroll with these keys.
  expect(rows()[0].keyDownEvents).toEqual(expect.arrayContaining([{ code: "ArrowDown" }, { code: "ArrowDown", shiftKey: true }]));
  await expect(mount(h(Table, { ...props, columns: [] }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
  const { selectedId: _one, ...several } = props;
  await mount(h(Table, { ...several, selectedIds: ["a"] }));
  await key({ ctrlKey: true, key: "a" }); expect(onSelectionChange).toHaveBeenLastCalledWith({ id: "a", ids: ["a", "b"] });
  await key({ key: "End", shiftKey: true }); expect(onSelectionChange).toHaveBeenLastCalledWith({ id: "b", ids: ["a", "b"] });
});

test("the arrow keys give a row the keyboard once Windows lets it have it", async () => {
  const rows = ["a", "b"].map((id) => ({ id, values: { name: id } }));
  const focusable = () => rendered.root.findAll((node: any) => node.type === "Pressable" && node.props.role === "listitem").map((node: any) => node.props.focusable);
  const focused: boolean[][] = [];
  await mount(h(Table, { columns: [{ id: "name", title: "Name" }], onSelectionChange: () => {}, rows, selectedId: "a" }));
  target.focus.mockImplementation(() => { focused.push(focusable()); });
  try {
    await act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onKeyDown)[0].props.onKeyDown({ nativeEvent: { key: "ArrowDown" } }); });
    expect(focused).toEqual([[false, true]]);
  } finally { target.focus.mockReset(); }
});

test("a row that is only drawn once a key goes to it gets the keyboard then", async () => {
  // Draws the first row and those the table asks for, as a long list does.
  const Short = ({ alwaysRender, data, renderItem }: any) => h("List" as any, null, [...new Set([0, ...alwaysRender.indices])].map((index: any) => h("Row" as any, { key: index }, renderItem({ index, item: data[index] }))));
  const list = require(require.resolve("@legendapp/list/react-native")); list.LegendList = Short;
  try {
    const rows = ["a", "b", "c"].map((id) => ({ id, values: { name: id } }));
    await mount(h(Table, { columns: [{ id: "name", title: "Name" }], onSelectionChange: () => {}, rows, selectedId: "a" }));
    target.focus.mockClear();
    await act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onKeyDown)[0].props.onKeyDown({ nativeEvent: { key: "End" } }); });
    expect(target.focus).toHaveBeenCalledTimes(1);
  } finally { list.LegendList = LegendList; }
});

test("split views report sizes, and the user's stay until the app asks for others", async () => {
  const onResize = vi.fn(), onSizes = vi.fn(), onSidebarCollapsedChange = vi.fn();
  const layout = () => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 500, width: 1001 } } }); });
  const divider = () => rendered.root.findAll((node: any) => node.type === "View" && node.props.accessibilityRole === "adjustable")[0].props;
  const props = { content: "content", onResize, onSidebarCollapsedChange, sidebar: "sidebar", sidebarWidth: 200 };
  await mount(h(SidebarSplitView, props)); await layout();
  expect(onResize).toHaveBeenLastCalledWith(expect.objectContaining({ contentWidth: 800, contentX: 201, height: 500, phase: "ready", sidebarWidth: 200 }));
  await act(async () => { divider().onKeyDown({ nativeEvent: { key: "ArrowRight" } }); }); expect(onResize).toHaveBeenLastCalledWith(expect.objectContaining({ sidebarWidth: 216 }));
  await update(h(SidebarSplitView, { ...props, sidebarWidth: 300 })); expect(onResize).toHaveBeenLastCalledWith(expect.objectContaining({ sidebarWidth: 300 }));
  await act(async () => { divider().onKeyDown({ nativeEvent: { key: "Enter" } }); }); expect(onSidebarCollapsedChange).toHaveBeenCalledExactlyOnceWith(true);
  expect(onResize).toHaveBeenLastCalledWith(expect.objectContaining({ contentWidth: 1001, sidebarWidth: 0 }));
  await expect(mount(h(SidebarSplitView, { ...props, sidebarWidth: 10 }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
  await mount(h(SplitView, { onResize: onSizes, panes: [{ content: "a", id: "a", initialSize: 100 }, { content: "b", id: "b", initialSize: 300 }] })); await layout();
  expect(onSizes).toHaveBeenLastCalledWith([250, 750]);
  await expect(mount(h(SplitView, { panes: [{ content: "a", id: "a" }, { content: "b", id: "a" }] }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("a right-click offers a row's swipe actions", async () => {
  const onAction = vi.fn();
  menu.mockResolvedValue(JSON.stringify({ key: "archive" }));
  await mount(h(SwipeActions, { children: "Row", leadingActions: [{ color: "#3E8E63", id: "archive", symbol: "archivebox", title: "Archive" }], onAction }));
  await act(async () => { rendered.root.findByType("Pressable").props.onTouchEnd({ nativeEvent: { button: 2, pageX: 5, pageY: 6 } }); });
  await vi.waitFor(() => expect(onAction).toHaveBeenCalledWith("archive"));
  await expect(mount(h(SwipeActions, { leadingActions: [{ color: "red" }] as never, onAction }))).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("/ui/windows has the same names on other platforms, which say that it is for Windows", () => {
  expect(Object.keys(Elsewhere).sort()).toEqual(Object.keys(OnWindows).sort());
  expect(() => Elsewhere.holdKeys("main")).toThrow(error("E_UNSUPPORTED_PLATFORM"));
  expect(Elsewhere.windowsRadius).toEqual(OnWindows.windowsRadius);
});
