import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { act, createElement as h } from "react";
const require = createRequire(import.meta.url);
const { create } = require("react-test-renderer");

vi.mock("react-native", () => import("./fixtures/react-native-windows"));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
vi.mock("../packages/desktop-windows/src/window-frame", () => import("../packages/desktop-windows/src/window-frame.windows"));

import { AppRegistry, DeviceEventEmitter, nativeModules, shell } from "./fixtures/react-native-windows";
const native = vi.fn(), bar = vi.fn(), menu = vi.fn();
let opened = 0;
const info = (id: string) => ({ id, instanceId: `instance-${opened}`, kind: "window", title: "Native title", parentId: null, modal: false, visible: true, focused: true, minimized: false, maximized: false, fullscreen: false, bounds: { displayId: "display", x: 0, y: 0, width: 900, height: 600 } });
nativeModules.NativeDesktopWindowManager = { call: async (method: string, args: string) => {
  const value = JSON.parse(args), result = native(method, value);
  if (method === "open") opened++;
  return JSON.stringify(result ?? (["open", "info", "observe"].includes(method) ? info(value.id) : method === "close" ? { closed: true } : null));
} };
nativeModules.NativeDesktopApp = { addListener() {}, removeListeners() {} };
const configure = shell.configureTitleBar;
shell.configureTitleBar = async (id, json) => { bar(id, JSON.parse(json)); return configure(); };
shell.showMenu = async json => JSON.stringify(menu(JSON.parse(json)));
shell.getWindowChrome = id => id === "main" ? JSON.stringify({ menuBar: false }) : "";

const windows = await import("../packages/desktop-windows/src/api");
const frame = await import("../packages/desktop-windows/src/frame.windows");
const { chromeOf, publishAppMenus, WindowSurface } = await import("../packages/windows-shell/src");

let rendered: any;
const focus = vi.fn();
const node = { blur() {}, focus, measureInWindow: (callback: Function) => callback(10, 4, 60, 32) };
const mount = (windowId = "doc") => act(async () => { rendered = create(h(WindowSurface, { children: h("Content" as any), windowId }), { createNodeMock: () => node }); });
const find = (label: string) => rendered.root.findAll((node: any) => typeof node.type === "string" && node.props.accessibilityLabel === label)[0]?.props;
const texts = () => rendered.root.findAllByType("Text").map((node: any) => node.props.children);
const press = (label: string) => act(async () => { find(label).onPress({ nativeEvent: {} }); await new Promise(resolve => setTimeout(resolve, 5)); });
const calls = () => native.mock.calls.map(([method]) => method);
const open = (options: object = {}) => windows.openWindow({ id: "doc", component: "Doc", title: "Notes", windows: {}, ...options });

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(async () => {
  if (rendered) await act(async () => { rendered.unmount(); rendered = undefined; });
  chromeOf("doc").reset(); publishAppMenus({ choose() {}, items: [] });
  vi.restoreAllMocks(); for (const mock of [bar, focus, menu, native]) mock.mockReset();
});

test("a window gets its title bar before it shows, and one that opens without it is as before", async () => {
  await open();
  expect(calls()).toEqual(["open", "show", "info"]);
  expect(native.mock.calls[0][1]).toEqual({ id: "doc", component: "Doc", props: { sparkWindowId: "doc" }, show: false, title: "Notes" });
  expect(bar.mock.calls[0]).toMatchObject(["doc", { backdrop: "mica", height: 48, passthrough: [] }]);
  expect(bar.mock.invocationCallOrder[0]).toBeLessThan(native.mock.invocationCallOrder[1]);

  native.mockClear(); await open({ show: false }); expect(calls()).toEqual(["open", "info"]);
  native.mockClear(); await open({ windows: undefined });
  expect(native.mock.calls).toEqual([["open", { id: "doc", component: "Doc", props: { sparkWindowId: "doc" }, show: true, title: "Notes" }]]);
  await mount(); expect(texts()).toEqual([]);
});

test("a window without a provider has its own title bar, also when it shows the main window's component", async () => {
  await open({ component: "main", props: { file: "a" } });
  const { props: initialProps } = native.mock.calls[0][1];
  expect(initialProps).toEqual({ file: "a", sparkWindowId: "doc" });
  const Root = AppRegistry.rootWrapper!({ initialProps });
  await act(async () => { rendered = create(h(Root, { initialProps }, h("Content" as any)), { createNodeMock: () => node }); });
  expect(texts()).toContain("Notes");
});

test("a background color replaces Mica unless the app asks for both", async () => {
  await open({ backgroundColor: "#112233" });
  expect(calls()).toEqual(["open", "show", "info"]); expect(bar.mock.calls[0][1].backdrop).toBe("none");
  bar.mockClear(); native.mockClear(); await open({ backgroundColor: "#112233", windows: { backdrop: "mica" } });
  // Mica shows where the host paints nothing.
  expect(native.mock.calls[1]).toEqual(["options", { id: "doc", options: { backgroundColor: "#00000000" } }]); expect(bar.mock.calls[0][1].backdrop).toBe("mica");
});

test("a window whose title bar fails is closed again", async () => {
  bar.mockImplementation(() => { throw Object.assign(new Error("No frame"), { code: "E_NATIVE" }); });
  await expect(open()).rejects.toThrow("No frame");
  expect(calls()).toEqual(["open", "close"]);
});

test("window options change the title bar, and only the rest reaches the host", async () => {
  await windows.setWindowOptions("doc", { title: "Plain" }); expect(native.mock.calls).toEqual([["options", { id: "doc", options: { title: "Plain" } }]]);
  await open({ windows: { titleBar: { subtitle: "Draft" } } }); await mount();
  expect(texts()).toEqual(["Notes", "Draft"]);
  native.mockClear();
  await act(async () => { await windows.setWindowOptions("doc", { title: "Letter", windows: { toolbar: { items: [{ id: "state", type: "label", text: "Ready" }] } } }); });
  expect(texts()).toEqual(["Letter", "Draft", "Ready"]);
  expect(native.mock.calls).toEqual([["options", { id: "doc", options: { title: "Letter" } }]]);
  await act(async () => { await windows.setWindowOptions("doc", { windows: { titleBar: { titleVisibility: "hidden" }, toolbar: { visible: false } } }); });
  expect(texts()).toEqual(["Draft"]);
});

test("window options for Windows are checked before anything opens", async () => {
  const invalid: [object, string][] = [
    [{ windows: { backdrop: "acrylic" } }, "E_INVALID_ARGUMENT"], [{ windows: { style: "tall" } }, "E_UNSUPPORTED_OPTION"], [{ windows: { menuBar: "no" } }, "E_INVALID_ARGUMENT"],
    [{ windows: { toolbar: { items: [{ id: "x", type: "dial" }] } } }, "E_INVALID_ARGUMENT"], [{ windows: { titleBar: { controls: [{ id: "x" }, { id: "x" }] } } }, "E_INVALID_ARGUMENT"],
    [{ kind: "overlay" }, "E_UNSUPPORTED_OPTION"], [{ titleBarStyle: "hidden" }, "E_UNSUPPORTED_OPTION"],
  ];
  for (const [options, code] of invalid) await expect(open(options), JSON.stringify(options)).rejects.toMatchObject({ code });
  expect(native).not.toHaveBeenCalled();
});

test("controls tell the window's listener what the user did, until the window closes", async () => {
  await open({ windows: {
    titleBar: { controls: [{ id: "share", label: "Share", symbol: "square.and.arrow.up" }, { id: "odd", label: "Odd", symbol: "no.such.symbol", disabled: true }] },
    toolbar: { items: [
      { id: "new", type: "button", label: "New" },
      { id: "view", type: "segmented", segments: [{ value: "list", label: "List" }, { value: "grid", label: "Grid" }], value: "list" },
      { id: "pin", type: "segmented", segments: [{ value: "on", label: "Pin" }], value: null },
      { id: "branch", type: "popup", label: "Branch", options: [{ value: "main", label: "main" }, { value: "a:b", label: "a:b" }], value: "main", items: [{ id: "add", label: "Add…", type: "action" }] },
      { id: "more", type: "menu", label: "More", items: [{ id: "zoom", label: "Zoom", type: "slider", min: 0, max: 100, value: 30, suffix: "%" }, { id: "gone", label: "Gone", type: "action", hidden: true }] },
    ] },
  } });
  await mount();
  const listener = vi.fn(); await frame.addWindowsWindowListener("doc", listener);
  // A symbol that Windows has no picture for leaves the label.
  expect(find("Odd").disabled).toBe(true); expect(texts()).toContain("Odd"); expect(texts()).not.toContain("Share");
  await press("Share"); await press("New"); await press("Grid"); await press("Pin");
  menu.mockReturnValueOnce({ key: "option:a:b" }); await press("Branch");
  expect(menu.mock.calls[0][0]).toMatchObject({ items: [{ checked: true, label: "main" }, { checked: false, label: "a:b" }, { type: "separator" }, { label: "Add…" }], windowId: "doc", x: 10, y: 36 });
  menu.mockReturnValueOnce({ key: "item:add" }); await press("Branch");
  menu.mockReturnValueOnce({ key: "value:40:zoom" }); await press("More");
  expect(menu.mock.calls[2][0].items).toEqual([expect.objectContaining({ label: "Zoom", type: "submenu" })]);
  expect(menu.mock.calls[2][0].items[0].items.map((item: any) => [item.label, item.checked])).toEqual([["0%", false], ["20%", false], ["30%", true], ["40%", false], ["60%", false], ["80%", false], ["100%", false]]);
  menu.mockReturnValueOnce({ canceled: true }); await press("More");
  const windowId = "doc";
  expect(listener.mock.calls.map(([event]) => event)).toEqual([
    { controlId: "share", type: "titleBarAction", windowId }, { itemId: "new", type: "toolbarAction", windowId },
    { itemId: "view", type: "toolbarSelectionChanged", value: "grid", windowId }, { itemId: "pin", type: "toolbarSelectionChanged", value: "on", windowId },
    { itemId: "branch", type: "toolbarSelectionChanged", value: "a:b", windowId }, { action: { itemId: "add", type: "action" }, itemId: "branch", type: "toolbarMenuAction", windowId },
    { action: { itemId: "zoom", type: "valueChanged", value: 40 }, itemId: "more", type: "toolbarMenuAction", windowId },
  ]);
  DeviceEventEmitter.emit("desktop", { type: "closed", windowId, instanceId: `instance-${opened}` });
  await press("New"); expect(listener).toHaveBeenCalledTimes(7);
});

test("a throwing listener reaches its own error handler", async () => {
  await open({ windows: { toolbar: { items: [{ id: "new", type: "button", label: "New" }] } } }); await mount();
  const onError = vi.fn(), listener = await frame.addWindowsWindowListener("doc", () => { throw Error("mine"); }, { onError });
  await press("New"); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "mine" }));
  await listener.remove(); await press("New"); expect(onError).toHaveBeenCalledOnce();
  await expect(frame.addWindowsWindowListener("doc", "no" as never)).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});

test("a search field and a label take text from the app and give what the user types", async () => {
  await open({ windows: { toolbar: { items: [{ id: "find", type: "search", value: "old" }, { id: "state", type: "label", text: "Ready" }] } } }); await mount();
  const listener = vi.fn(); await frame.addWindowsWindowListener("doc", listener);
  const field = () => rendered.root.findByType("TextInput").props;
  const key = (key: string, shiftKey = false) => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onKeyDown && node.findAllByType("TextInput").length)[0].props.onKeyDown({ nativeEvent: { key, shiftKey } }); });
  expect(field().value).toBe("old");
  await act(async () => { field().onChangeText("new"); }); await key("Enter", true); await key("Escape");
  expect(field().value).toBe("");
  expect(listener.mock.calls.map(([{ shiftKey, type, value }]) => [type, value, shiftKey])).toEqual([["toolbarSearchChanged", "new", false], ["toolbarSearchSubmitted", "new", true], ["toolbarSearchChanged", "", false]]);
  await act(async () => { await frame.focusToolbarSearch("doc", "find", { value: "needle" }); });
  expect(field().value).toBe("needle"); expect(focus).toHaveBeenCalledOnce();
  // The user changed the text since, so the same value counts again.
  await act(async () => { await frame.setToolbarItemText("doc", "find", "old"); await frame.setToolbarItemText("doc", "state", "Saved"); });
  expect(field().value).toBe("old"); expect(texts()).toContain("Saved");
  await expect(frame.focusToolbarSearch("doc", "state")).rejects.toMatchObject({ code: "E_NOT_FOUND" });
  await expect(frame.setToolbarItemText("doc", "nope", "x")).rejects.toMatchObject({ code: "E_NOT_FOUND" });
});

test("the title bar has the app's menus, and a narrow or plain one does not spell them out", async () => {
  const choose = vi.fn(), item = { enabled: true, key: "item:2", label: "Open", type: "action" as const };
  publishAppMenus({ choose, items: [{ accessKey: "F", enabled: true, items: [item], key: "item:1", label: "File", type: "submenu" }, { accessKey: "E", enabled: true, items: [item], key: "item:3", label: "Edit", type: "submenu" }] });
  await open(); await mount();
  const resize = (width: number) => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 48, width, x: 0, y: 0 } } }); });
  await resize(900); expect(texts()).toEqual(["File", "Edit", "Notes"]);
  menu.mockReturnValueOnce({ navigate: "right" }).mockReturnValueOnce({ key: "item:2" });
  await act(async () => { DeviceEventEmitter.emit("sparkWindowsMenuKey", { letter: "f", windowId: "doc" }); await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(menu.mock.calls.map(([request]) => [request.menuBar, request.keyboard])).toEqual([[true, true], [true, true]]); expect(choose).toHaveBeenCalledWith("item:2", "doc");
  await resize(300); expect(texts()).not.toContain("File"); expect(find("Menu")).toBeDefined();
  // A title that has almost no room left goes away.
  await act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.pointerEvents === "none" && node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { width: 40 } } }); });
  expect(texts()).not.toContain("Notes");
  await act(async () => { await windows.setWindowOptions("doc", { windows: { menuBar: false } }); });
  expect(find("Menu")).toBeUndefined(); expect(bar.mock.calls.at(-1)![1].height).toBe(32);
});

test("the main window's title bar comes from its configuration, and has the native title", async () => {
  await mount("main"); expect(texts()).toEqual(["Native title"]);
  expect(JSON.parse(bar.mock.calls[0][1].chrome)).toEqual({ menuBar: false });
});
