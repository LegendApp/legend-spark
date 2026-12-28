import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import { act, createElement as h, Fragment, StrictMode } from "react";
const { create } = createRequire(import.meta.url)("react-test-renderer");
const { showWindow, setWindowOptions } = vi.hoisted(() => ({ showWindow: vi.fn(), setWindowOptions: vi.fn() }));

vi.mock("react-native", () => import("./fixtures/react-native-windows"));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
vi.mock("@legendapp/spark-desktop-windows/src/api", () => ({ setWindowOptions, showWindow }));
vi.mock("@legendapp/spark-ui", () => import("../packages/ui/src/index.windows"));
vi.mock("@legendapp/spark-ui/src/sidebar", () => ({ Sidebar: "Sidebar" }));
vi.mock("../packages/settings-ui/src/options", () => import("../packages/settings-ui/src/options.windows"));
vi.mock("../packages/settings-ui/src/rows", () => import("../packages/settings-ui/src/rows.windows"));
vi.mock("../packages/settings-ui/src/window", () => import("../packages/settings-ui/src/window.windows"));

import { createSettingsWindowOptions, SettingsImageChoiceRow, SettingsPage, SettingsSection, SettingsSelectRow, SettingsSwitchRow, SettingsWindow, VirtualizedSettingsWindow } from "../packages/desktop/ui-settings";

const general = h(SettingsPage, { id: "general", title: "General", icon: "gearshape", children: "General content" });
const advanced = h(SettingsPage, { id: "advanced", title: "Advanced", icon: "wrench", heading: "For experts", children: "Advanced content" });
const pages = h(Fragment, null, general, false, advanced);
let rendered: any;
const mount = (element: any) => act(async () => { rendered = create(element); });
const sidebar = () => rendered.root.findByType("Sidebar").props;
const headings = () => rendered.root.findAll((node: any) => node.type === "Text" && node.props.accessibilityRole === "header").map((node: any) => node.props.children);
const layout = (width: number, height: number) => act(async () => { rendered.root.findAll((node: any) => node.type === "View" && node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height, width } } }); });
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  showWindow.mockReset().mockResolvedValue(undefined); setWindowOptions.mockReset().mockResolvedValue(undefined);
  const original = console.error;
  vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(async () => { if (rendered) await act(async () => { rendered.unmount(); rendered = undefined; }); vi.restoreAllMocks(); });

test("the window shows one page at a time, once it has a size", async () => {
  expect(SettingsWindow).toBe(VirtualizedSettingsWindow);
  const onSelectionChange = vi.fn();
  await mount(h(StrictMode, null, h(SettingsWindow, { appearance: "dark", children: pages, onSelectionChange, windowId: "settings" })));
  expect(sidebar().items).toEqual([{ id: "general", label: "General", symbol: "gearshape", symbolSize: 16 }, { id: "advanced", label: "Advanced", symbol: "wrench", symbolSize: 16 }]);
  expect(setWindowOptions).toHaveBeenLastCalledWith("settings", { appearance: "dark" });
  await layout(0, 0); expect(showWindow).not.toHaveBeenCalled();
  await layout(820, 608); await layout(900, 608); expect(showWindow).toHaveBeenCalledExactlyOnceWith("settings");
  expect(headings()).toEqual(["General"]);
  await act(async () => { sidebar().onSelectionChange({ id: "advanced" }); sidebar().onSelectionChange({ id: null }); });
  expect(headings()).toEqual(["For experts"]); expect(onSelectionChange.mock.calls).toEqual([["advanced"]]);
});

test("a controlled window keeps its owner's page", async () => {
  const onSelectionChange = vi.fn();
  await mount(h(SettingsWindow, { children: pages, onSelectionChange, selectedPageId: "general", windowId: "settings" }));
  await act(async () => { sidebar().onSelectionChange({ id: "advanced" }); });
  expect(onSelectionChange).toHaveBeenCalledExactlyOnceWith("advanced"); expect(sidebar().selectedId).toBe("general");
});

test("a window that cannot be shown reports it and tries again", async () => {
  const onError = vi.fn();
  showWindow.mockRejectedValueOnce(Object.assign(new Error("Window not found"), { code: "E_NOT_FOUND" }));
  await mount(h(SettingsWindow, { children: pages, onError, windowId: "settings" }));
  await layout(820, 608); expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: "E_NOT_FOUND" }));
  await layout(821, 608); expect(showWindow).toHaveBeenCalledTimes(2);
});

test("rows name their controls, and arrows choose an image", async () => {
  const options = [{ label: "Canvas", value: "canvas", image: 11 }, { label: "Outline", value: "outline", image: 12 }];
  const onLayout = vi.fn(), onWrap = vi.fn();
  const section = (disabled: boolean) => h(SettingsSection, { title: "Editor", children: [
    h(SettingsSwitchRow, { key: "wrap", label: "Wrap", description: "Long lines", info: "Editor only", value: true, onValueChange: onWrap }),
    h(SettingsSelectRow, { key: "save", label: "Save", options: options.map(({ label, value }) => ({ label, value })), value: "canvas", onValueChange() {}, disabled }),
    h(SettingsImageChoiceRow, { key: "layout", label: "Layout", options, value: "canvas", onValueChange: onLayout, disabled }),
  ] });
  await mount(section(false));
  const withRole = (role: string) => rendered.root.findAll((node: any) => typeof node.type === "string" && node.props.accessibilityRole === role).map((node: any) => node.props);
  expect(headings()).toEqual(["Editor"]); expect(rendered.root.findAllByType("Text").map((node: any) => node.props.children)).toEqual(expect.arrayContaining(["On", "Long lines"]));
  expect(withRole("switch")[0]).toMatchObject({ accessibilityLabel: "Wrap", accessibilityHint: "Long lines Editor only" });
  await act(async () => { withRole("switch")[0].onPress({ nativeEvent: {} }); }); expect(onWrap).toHaveBeenCalledExactlyOnceWith(false);
  expect(withRole("radio").map(({ accessibilityLabel, accessibilityState, focusable }: any) => ({ accessibilityLabel, accessibilityState, focusable }))).toEqual([
    { accessibilityLabel: "Canvas", accessibilityState: { checked: true, disabled: false }, focusable: true }, { accessibilityLabel: "Outline", accessibilityState: { checked: false, disabled: false }, focusable: false },
  ]);
  withRole("radiogroup")[0].onKeyDown({ nativeEvent: { key: "ArrowLeft" } }); withRole("radio")[0].onPress({ nativeEvent: {} }); expect(onLayout).not.toHaveBeenCalled();
  withRole("radiogroup")[0].onKeyDown({ nativeEvent: { key: "ArrowRight" } }); expect(onLayout).toHaveBeenCalledExactlyOnceWith("outline");
  await act(async () => { rendered.update(section(true)); });
  withRole("radiogroup")[0].onKeyDown({ nativeEvent: { key: "ArrowRight" } }); expect(onLayout).toHaveBeenCalledTimes(1); expect(withRole("radio")[0].focusable).toBe(false);
});

test("the window's options are a plain title bar, without what is for the Mac", () => {
  expect(createSettingsWindowOptions({ title: "Preferences", macos: { toolbar: { visible: false } } })).toEqual({
    title: "Preferences", show: false, size: { width: 820, height: 640 }, minSize: { width: 720, height: 500 }, windows: { menuBar: false },
  });
  expect(createSettingsWindowOptions({ windows: { backdrop: "none" } }).windows).toEqual({ backdrop: "none", menuBar: false });
});
