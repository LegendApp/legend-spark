import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { createRequire } from "node:module";
import React, { act, createRef } from "react";
const { create } = createRequire(import.meta.url)("react-test-renderer");
const { platform, registered, commands } = vi.hoisted(() => ({ platform: { OS: "macos", Version: "26.0" }, registered: vi.fn(() => true), commands: { focus: vi.fn(), blur: vi.fn() } }));
vi.mock("react-native", () => ({ Platform: platform, UIManager: { hasViewManagerConfig: registered }, View: "View", Text: "Text", requireNativeComponent: (name: string) => name }));
vi.mock("../packages/ui/src/text-input-search/TextInputSearchNativeComponent", () => ({ default: "TextInputSearch", Commands: commands }));
vi.mock("../packages/ui/src/appkit-split-view/SidebarSplitViewNativeComponent", () => ({ default: "SidebarSplitView" }));
vi.mock("../packages/ui/src/sidebar/SidebarNativeComponent", () => ({ default: "Sidebar" }));
vi.mock("../packages/ui/src/sidebar/SidebarItemNativeComponent", () => ({ default: "SidebarItem" }));
vi.mock("../packages/ui/src/sf-symbol/SFSymbolNativeComponent", () => ({ default: "SFSymbol" }));
vi.mock("../packages/ui/src/swipe-actions/SwipeActionsNativeComponent", () => ({ default: "SwipeActions" }));
import { TextInputSearch, type TextInputSearchRef } from "../packages/ui/src/text-input-search";
import { SidebarSplitView } from "../packages/ui/src/appkit-split-view";
import { Sidebar, SidebarItem } from "../packages/ui/src/sidebar";
import { GlassView, getGlassAvailability } from "../packages/ui/src/glass-effect-view";
import { SFSymbol } from "../packages/ui/src/sf-symbol";
import { SwipeActions } from "../packages/ui/src/swipe-actions";
let rendered: any;
async function mount(element: React.ReactElement) { await act(async () => { rendered = create(element, { createNodeMock: () => ({ measureInWindow: (cb: Function) => cb(0, 0, 100, 30) }) }); }); }
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; platform.OS = "macos"; platform.Version = "26.0"; registered.mockReturnValue(true); commands.focus.mockClear(); commands.blur.mockClear();
  const original = console.error; vi.spyOn(console, "error").mockImplementation((...args) => { if (!String(args[0]).startsWith("react-test-renderer is deprecated")) original(...args); });
});
afterEach(async () => { if (rendered) await act(async () => { rendered.unmount(); rendered = undefined; }); vi.restoreAllMocks(); });
test("search clears controlled text, acknowledges edits, and owns a bounded ref", async () => {
  const ref = createRef<TextInputSearchRef>(), onChangeText = vi.fn(), onError = vi.fn();
  await mount(React.createElement(TextInputSearch, { value: "", onChangeText, onError, ref }));
  let native = rendered.root.findByType("TextInputSearch").props;
  expect(native.text).toBe(""); expect(native.controlled).toBe(true);
  await act(async () => native.onChangeText({ nativeEvent: { text: "typed", eventCount: 1 } }));
  native = rendered.root.findByType("TextInputSearch").props; expect(native.text).toBe(""); expect(native.eventCount).toBe(1); expect(onChangeText).toHaveBeenCalledWith("typed");
  const handle = ref.current!; handle.focus(); handle.blur(); expect(commands.focus).toHaveBeenCalledTimes(1); expect(commands.blur).toHaveBeenCalledTimes(1);
  native.onChangeText({ nativeEvent: { text: 12, eventCount: 2 } }); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" }));
  await act(async () => { rendered.unmount(); rendered = undefined; }); expect(() => handle.focus()).toThrow(expect.objectContaining({ code: "E_CLOSED" }));
});
test("search rejects TextInput's macos options instead of ignoring them", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(mount(React.createElement(TextInputSearch, { value: "", onChangeText: vi.fn(), macos: { onFocus: vi.fn() } } as any))).rejects.toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("uncontrolled search edits preserve native ownership without a React render", async () => {
  const onChangeText = vi.fn(); await mount(React.createElement(TextInputSearch, { defaultValue: "query", onChangeText }));
  const before = rendered.root.findByType("TextInputSearch").props;
  await act(async () => {
    for (const [text, eventCount] of [["edit", 1], ["newer", 2], ["stale", 1]] as const) before.onChangeText({ nativeEvent: { text, eventCount } });
  });
  expect(rendered.root.findByType("TextInputSearch").props).toBe(before);
  expect(onChangeText.mock.calls).toEqual([["edit"], ["newer"]]);
});
test("split views preserve zero metrics and expose explicit readiness without native envelopes", async () => {
  const onResize = vi.fn(), onError = vi.fn();
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", onResize, onError, titleBar: { content: { height: 50, overlay: { color: "#ffffff" } } } }));
  const native = rendered.root.findByType("SidebarSplitView"); expect(native.props.contentTitlebarOverlayOpacity).toBe(1); expect(native.props.contentTitlebarHeight).toBe(50);
  const data = { contentHeight: 100, contentWidth: 500, sidebarHeight: 100, sidebarWidth: 200, listHeight: 0, listWidth: 0, listX: 0, contentX: 201, sidebarX: 0, sidebarY: 0, contentY: 0, listY: 0, inspectorHeight: 0, inspectorWidth: 0, inspectorX: 0, inspectorY: 0, height: 100, isLayoutReady: false, isVertical: true };
  await act(async () => native.props.onSplitViewDidResize({ nativeEvent: data }));
  expect(native.props.hasList).toBe(false);
  expect(onResize.mock.calls[0][0]).toEqual({ contentHeight: 100, contentWidth: 500, sidebarHeight: 100, sidebarWidth: 200, listHeight: 0, listWidth: 0, listX: 0, contentX: 201, sidebarX: 0, sidebarY: 0, contentY: 0, listY: 0, inspectorHeight: 0, inspectorWidth: 0, inspectorX: 0, inspectorY: 0, height: 100, phase: "provisional" });
  await act(async () => native.props.onSplitViewDidResize({ nativeEvent: { ...data, sidebarWidth: 0, sidebarHeight: 0, isLayoutReady: true } }));
  const panes = rendered.root.findAllByType("View"); expect(panes[0].props.style.width).toBe(0); expect(panes[0].props.style.height).toBe(0); expect(onResize.mock.calls[1][0].phase).toBe("ready");
  native.props.onSplitViewDidResize({ nativeEvent: { ...data, contentWidth: NaN } }); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" })); expect(onResize).toHaveBeenCalledTimes(2);
});
test("split views pass glass, divider and startup options and validate their colors", async () => {
  const panes = { sidebar: "Sidebar", content: "Content" };
  await mount(React.createElement(SidebarSplitView, { ...panes, contentGlassTint: { color: "#ffffff80" }, contentGlassUnderSidebar: true, sharedGlassTint: { color: "#000000", opacity: 0.3 }, dividerColor: { light: "#ffffff", dark: "#000000" }, startupPending: true }));
  const native = () => rendered.root.findByType("SidebarSplitView").props;
  expect(native()).toMatchObject({ contentGlassTintColor: "#ffffff80", contentGlassTintOpacity: 1, contentGlassUnderSidebar: true, sharedGlassTintColor: "#000000", sharedGlassTintOpacity: 0.3, dividerColor: "#ffffff", dividerColorDark: "#000000", startupPending: true });
  await act(async () => rendered.update(React.createElement(SidebarSplitView, { ...panes, dividerColor: "#00000000" })));
  expect(native()).toMatchObject({ dividerColor: "#00000000" }); expect(native().dividerColorDark).toBeUndefined();
  for (const bad of [{ dividerColor: "red" }, { dividerColor: { light: "#ffffff" } }, { contentGlassTint: { color: "blue" } }, { sharedGlassTint: { color: "#ffffff", opacity: 2 } }])
    await expect(mount(React.createElement(SidebarSplitView, { ...panes, ...bad } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("split views report native sidebar collapse and validate the callback", async () => {
  const onSidebarCollapsedChange = vi.fn(), onError = vi.fn();
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", onSidebarCollapsedChange, onError }));
  const native = rendered.root.findByType("SidebarSplitView");
  await act(async () => native.props.onSidebarCollapsedChange({ nativeEvent: { collapsed: true } }));
  await act(async () => native.props.onSidebarCollapsedChange({ nativeEvent: { collapsed: false } }));
  expect(onSidebarCollapsedChange.mock.calls).toEqual([[true], [false]]);
  native.props.onSidebarCollapsedChange({ nativeEvent: { collapsed: "yes" } });
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" })); expect(onSidebarCollapsedChange).toHaveBeenCalledTimes(2);
  await expect(mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", onSidebarCollapsedChange: "no" as never }))).rejects.toThrow("Expected sidebar collapsed change callback");
});
test("split views lay out native expansion while the collapsed prop is unchanged", async () => {
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", sidebarCollapsed: true }));
  const native = rendered.root.findByType("SidebarSplitView");
  expect(native.findAllByType("View")[0].props.style.width).toBe(0);
  await act(async () => {
    native.props.onSidebarCollapsedChange({ nativeEvent: { collapsed: false } });
    native.props.onSplitViewDidResize({ nativeEvent: { contentHeight: 100, contentWidth: 500, sidebarHeight: 100, sidebarWidth: 220, listHeight: 0, listWidth: 0, listX: 0, contentX: 221, sidebarX: 0, sidebarY: 0, contentY: 0, listY: 0, inspectorHeight: 0, inspectorWidth: 0, inspectorX: 0, inspectorY: 0, height: 100, isLayoutReady: true } });
  });
  expect(native.props.sidebarCollapsed).toBe(true);
  expect(native.findAllByType("View")[0].props.style.width).toBe(220);
});
test("split views host an optional native list column after the sidebar and content panes", async () => {
  const onResize = vi.fn();
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", list: "List", content: "Content", listWidth: 360, listMinWidth: 280, onResize }));
  const native = rendered.root.findByType("SidebarSplitView");
  expect(native.props).toMatchObject({ hasList: true, listWidth: 360, listMinWidth: 280 });
  // Child order is the native mount contract: 0 sidebar, 1 content, 2 list.
  let panes = native.findAllByType("View").filter((view: { parent: unknown }) => view.parent === native);
  expect(panes.map((pane: { props: { children: unknown } }) => pane.props.children)).toEqual(["Sidebar", "Content", "List"]);
  expect(panes[2].props.style.width).toBe(360);
  const data = { contentHeight: 100, contentWidth: 400, sidebarHeight: 100, sidebarWidth: 200, listHeight: 100, listWidth: 300, listX: 201, contentX: 502, sidebarX: 8, sidebarY: 52, contentY: 0, listY: 0, inspectorHeight: 0, inspectorWidth: 0, inspectorX: 0, inspectorY: 0, height: 100, isLayoutReady: true, isVertical: true };
  await act(async () => native.props.onSplitViewDidResize({ nativeEvent: data }));
  panes = native.findAllByType("View").filter((view: { parent: unknown }) => view.parent === native);
  expect(panes[2].props.style).toMatchObject({ width: 300, height: 100 });
  // Fabric measures panes from these origins, so they must be where AppKit placed each pane.
  expect(panes.map((pane: { props: { style: { left: number; top: number } } }) => [pane.props.style.left, pane.props.style.top])).toEqual([[8, 52], [502, 0], [201, 0]]);
  expect(onResize.mock.calls[0][0]).toMatchObject({ listWidth: 300, listX: 201, contentX: 502, phase: "ready" });
});
test("split views host an optional trailing inspector, positioned from native metrics, and report native toggles", async () => {
  const onInspectorCollapsedChange = vi.fn(), onResize = vi.fn(), onError = vi.fn();
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", inspector: "Inspector", inspectorWidth: 300, inspectorMinWidth: 240, onInspectorCollapsedChange, onResize, onError }));
  const native = rendered.root.findByType("SidebarSplitView");
  expect(native.props).toMatchObject({ hasInspector: true, hasList: false, inspectorWidth: 300, inspectorMinWidth: 240, inspectorCollapsed: false });
  // Child order is the native mount contract: the inspector comes last (index 2 without a list, 3 with one).
  let panes = native.findAllByType("View").filter((view: { parent: unknown }) => view.parent === native);
  expect(panes.map((pane: { props: { children: unknown } }) => pane.props.children)).toEqual(["Sidebar", "Content", "Inspector"]);
  expect(panes[2].props.style.width).toBe(300);
  const data = { contentHeight: 100, contentWidth: 400, sidebarHeight: 100, sidebarWidth: 200, listHeight: 0, listWidth: 0, listX: 0, contentX: 201, sidebarX: 0, sidebarY: 0, contentY: 0, listY: 0, inspectorHeight: 100, inspectorWidth: 280, inspectorX: 602, inspectorY: 0, height: 100, isLayoutReady: true };
  await act(async () => native.props.onSplitViewDidResize({ nativeEvent: data }));
  panes = native.findAllByType("View").filter((view: { parent: unknown }) => view.parent === native);
  expect(panes[2].props.style).toMatchObject({ left: 602, top: 0, width: 280, height: 100 });
  expect(onResize.mock.calls[0][0]).toMatchObject({ inspectorWidth: 280, inspectorX: 602, phase: "ready" });
  native.props.onSplitViewDidResize({ nativeEvent: { ...data, inspectorWidth: NaN } }); expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" }));
  await act(async () => native.props.onInspectorCollapsedChange({ nativeEvent: { collapsed: true } }));
  expect(onInspectorCollapsedChange.mock.calls).toEqual([[true]]);
  native.props.onInspectorCollapsedChange({ nativeEvent: { collapsed: 1 } }); expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" }));
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", list: "List", inspector: "Inspector" }));
  expect(rendered.root.findByType("SidebarSplitView").findAllByType("View").filter((view: { parent: unknown }) => view.parent === rendered.root.findByType("SidebarSplitView")).map((pane: { props: { children: unknown } }) => pane.props.children)).toEqual(["Sidebar", "Content", "List", "Inspector"]);
});
test("split views validate inspector options", async () => {
  for (const props of [{ inspectorWidth: 100, inspectorMinWidth: 220 }, { inspectorMinWidth: NaN }, { inspectorCollapsed: "yes" }, { onInspectorCollapsedChange: "no" }]) {
    await expect(mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", inspector: "Inspector", ...props } as never))).rejects.toThrow();
  }
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", inspector: false }));
  expect(rendered.root.findByType("SidebarSplitView").props.hasInspector).toBe(false);
});
test.each([undefined, null, false, true, ""])("split views omit non-rendering conditional list values (%s)", async list => {
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", list }));
  const native = rendered.root.findByType("SidebarSplitView");
  expect(native.props.hasList).toBe(false);
  expect(native.children).toHaveLength(2);
});
test("split views retain content across list toggles and render a numeric zero list", async () => {
  const mounted = vi.fn(), unmounted = vi.fn();
  function Content() { React.useEffect(() => { mounted(); return unmounted; }, []); return React.createElement("ContentProbe"); }
  const content = React.createElement(Content);
  for (const list of [undefined, "List", null, 0]) {
    const element = React.createElement(SidebarSplitView, { sidebar: "Sidebar", content, list });
    if (!rendered) await mount(element); else await act(async () => rendered.update(element));
    const native = rendered.root.findByType("SidebarSplitView");
    expect(native.props.hasList).toBe(list === "List" || list === 0);
    expect(mounted).toHaveBeenCalledTimes(1); expect(unmounted).not.toHaveBeenCalled();
  }
});
test("split views require complete native list metrics but allow older initial hints", async () => {
  const onResize = vi.fn(), onError = vi.fn();
  await mount(React.createElement(SidebarSplitView, { sidebar: "Sidebar", content: "Content", onResize, onError,
    initialPaneMetrics: { contentHeight: 100, contentWidth: 500, sidebarHeight: 100, sidebarWidth: 200 } }));
  const native = rendered.root.findByType("SidebarSplitView");
  const data = { contentHeight: 100, contentWidth: 500, sidebarHeight: 100, sidebarWidth: 200, listHeight: 0, listWidth: 0, listX: 0, contentX: 201, sidebarX: 0, sidebarY: 0, contentY: 0, listY: 0, inspectorHeight: 0, inspectorWidth: 0, inspectorX: 0, inspectorY: 0, height: 100, isLayoutReady: true };
  for (const field of ["listWidth", "listHeight"] as const) {
    for (const invalid of [undefined, NaN, -1]) {
      native.props.onSplitViewDidResize({ nativeEvent: { ...data, [field]: invalid } });
      expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" }));
    }
  }
  expect(onResize).not.toHaveBeenCalled();
  await act(async () => native.props.onSplitViewDidResize({ nativeEvent: data }));
  expect(onResize).toHaveBeenCalledWith(expect.objectContaining({ listWidth: 0, listHeight: 0, phase: "ready" }));
});
test("sidebar data selection can be cleared and unknown/disabled choices reject", async () => {
  const onSelectionChange = vi.fn(), onError = vi.fn();
  await mount(React.createElement(Sidebar, { items: [{ id: "a", label: "A" }, { id: "b", label: "B", selectable: false }], selectedId: "a", onSelectionChange, onError }));
  let native = rendered.root.findByType("Sidebar").props;
  await act(async () => native.onSidebarSelectionChange({ nativeEvent: { id: "", idsJson: "[]" } }));
  expect(onSelectionChange).toHaveBeenCalledWith({ id: null, ids: [] }); native = rendered.root.findByType("Sidebar").props; expect(native.selectedIdsJson).toBe('["a"]'); expect(native.allowsMultipleSelection).toBe(false); expect(native.selectionRevision).toBe(1);
  native.onSidebarSelectionChange({ nativeEvent: { id: "b", idsJson: '["b"]' } }); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" })); expect(onSelectionChange).toHaveBeenCalledTimes(1);
});
test("sidebar list style defaults to the source list, passes the others through and rejects unknown styles", async () => {
  const items = [{ id: "a", label: "A" }], onSelectionChange = vi.fn();
  await mount(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange }));
  expect(rendered.root.findByType("Sidebar").props.listStyle).toBe("sidebar");
  await act(async () => rendered.update(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange, listStyle: "plain" })));
  expect(rendered.root.findByType("Sidebar").props.listStyle).toBe("plain");
  await act(async () => rendered.update(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange, listStyle: "inset" })));
  expect(rendered.root.findByType("Sidebar").props.listStyle).toBe("inset");
  await expect(mount(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange, listStyle: "grouped" } as never))).rejects.toThrow("Invalid sidebar list style");
});
test("sidebar data rows carry symbols, colors and an app-managed disclosure", async () => {
  const onSelectionChange = vi.fn(), onExpandedChange = vi.fn();
  const row = { id: "src", label: "src", symbol: "folder", symbolColor: "#336699", symbolSize: 13, color: "#112233CC", indent: -4, disclosure: "collapsed", disclosureColor: "#445566" } as const;
  await mount(React.createElement(Sidebar, { items: [row], selectedId: null, onSelectionChange, onExpandedChange }));
  const { label, ...rest } = row;
  expect(JSON.parse(rendered.root.findByType("Sidebar").props.itemsJson)).toEqual([{ ...rest, title: label, selectable: true }]);
  await act(async () => rendered.root.findByType("Sidebar").props.onSidebarExpandedChange({ nativeEvent: { id: "src", expanded: true } }));
  expect(onExpandedChange).toHaveBeenCalledExactlyOnceWith({ id: "src", expanded: true });
  for (const bad of [{ symbolColor: "red" }, { color: "#123" }, { disclosure: "open" }, { symbolSize: 0 }, { indent: Number.NaN }])
    await expect(mount(React.createElement(Sidebar, { items: [{ ...row, ...bad }], selectedId: null, onSelectionChange } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("sidebar children beside items draw existing rows only", async () => {
  const onSelectionChange = vi.fn(), items = [{ id: "header", label: "Files", selectable: false }, { id: "a", label: "A" }];
  const child = (id: string) => React.createElement(SidebarItem, { id, selectable: id === "a" }, "Drawn");
  await mount(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange, children: child("header") }));
  expect(rendered.root.findAllByType("SidebarItem")).toHaveLength(1);
  await expect(mount(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange, children: child("other") }))).rejects.toThrow("must draw an item row");
});
test("sidebar reports presses, right-clicks and dropped files, and rejects malformed ones", async () => {
  const onSelectionChange = vi.fn(), onPressStart = vi.fn(), onContextMenu = vi.fn(), onFileDrop = vi.fn(), onError = vi.fn();
  const items = [{ id: "/a", label: "A" }, { id: "/b", label: "B", selectable: false }];
  await mount(React.createElement(Sidebar, { items, selectedId: null, contextMenuTargetId: "/a", onSelectionChange, onPressStart, onContextMenu, onFileDrop, onError }));
  const native = rendered.root.findByType("Sidebar").props;
  expect(native).toMatchObject({ contextMenuTargetId: "/a", contextHighlightEnabled: true, fileDropEnabled: true });
  native.onSidebarPressStart({ nativeEvent: { id: "/a" } }); native.onSidebarPressStart({ nativeEvent: { id: "/b" } }); native.onSidebarPressStart({ nativeEvent: { id: "gone" } });
  expect(onPressStart.mock.calls).toEqual([[{ id: "/a" }]]);
  const click = { id: "/b", x: 1, y: 2, pageX: 3, pageY: 4, altKey: false, ctrlKey: true, metaKey: false, shiftKey: false };
  native.onSidebarContextMenu({ nativeEvent: click });
  expect(onContextMenu).toHaveBeenCalledExactlyOnceWith({ id: "/b", position: { x: 1, y: 2 }, windowPosition: { x: 3, y: 4 }, modifiers: { alt: false, control: true, meta: false, shift: false } });
  native.onSidebarFileDrop({ nativeEvent: { id: "/b", pathsJson: '["/tmp/x"]', duplicate: true } });
  expect(onFileDrop).toHaveBeenCalledExactlyOnceWith({ id: "/b", paths: ["/tmp/x"], duplicate: true });
  expect(onError).not.toHaveBeenCalled();
  native.onSidebarContextMenu({ nativeEvent: { ...click, x: "1" } });
  for (const pathsJson of ["", "[]", '["relative"]', "{}"]) native.onSidebarFileDrop({ nativeEvent: { id: "/b", pathsJson, duplicate: false } });
  expect(onError).toHaveBeenCalledTimes(5); expect(onFileDrop).toHaveBeenCalledTimes(1);
  await act(async () => rendered.update(React.createElement(Sidebar, { items, selectedId: null, onSelectionChange })));
  expect(rendered.root.findByType("Sidebar").props.fileDropEnabled).toBe(false);
});
test("sidebar selection has no silent write path", async () => {
  await expect(mount(React.createElement(Sidebar, { items: [{ id: "a", label: "A" }], selectedId: null } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  await expect(mount(React.createElement(Sidebar, { items: [{ id: "a", label: "A" }], selectedId: null, onSelectionChange: "nope" } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("sidebar selection acknowledgments reuse the serialized rows and refreshed items replace the cache", async () => {
  const stringify = vi.spyOn(JSON, "stringify"), onSelectionChange = vi.fn();
  const items = [{ id: "a", label: "A" }];
  await mount(React.createElement(Sidebar, { items, selectedId: "a", onSelectionChange }));
  const serialized = stringify.mock.calls.length;
  const before = rendered.root.findByType("Sidebar").props;
  await act(async () => before.onSidebarSelectionChange({ nativeEvent: { id: "", idsJson: "[]" } }));
  expect(stringify.mock.calls.length).toBe(serialized);
  const after = rendered.root.findByType("Sidebar").props;
  expect(after.itemsJson).toBe(before.itemsJson); expect(after.selectionRevision).toBe(1);
  await act(async () => rendered.update(React.createElement(Sidebar, { items: [{ id: "b", label: "B" }], selectedId: "b", onSelectionChange })));
  expect(JSON.parse(rendered.root.findByType("Sidebar").props.itemsJson)).toEqual([{ id: "b", title: "B", selectable: true }]);
});
test("custom sidebar rows take the native row width once it is reported", async () => {
  const onError = vi.fn();
  await mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), onError, children: React.createElement(SidebarItem, { id: "row", style: { minHeight: 34 } }, "Content") }));
  expect(rendered.root.findByType("SidebarItem").props.style).toEqual({ minHeight: 34 });
  const native = rendered.root.findByType("Sidebar").props;
  await act(async () => native.onSidebarRowLayout({ nativeEvent: { width: 288 } }));
  expect(rendered.root.findByType("SidebarItem").props.style).toEqual([{ minHeight: 34 }, { width: 288 }]);
  await act(async () => rendered.root.findByType("Sidebar").props.onSidebarRowLayout({ nativeEvent: { width: Number.NaN } }));
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" }));
  expect(rendered.root.findByType("SidebarItem").props.style).toEqual([{ minHeight: 34 }, { width: 288 }]);
});
test("custom sidebar rows expose owned context-menu coordinates", async () => {
  const onContextMenu = vi.fn();
  await mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), children: React.createElement(SidebarItem, { id: "row", rowHeight: "auto", onContextMenu }, "Content") }));
  const native = rendered.root.findByType("SidebarItem").props; expect(native.autoHeight).toBe(true); expect(native.itemId).toBe("row");
  native.onRightClick({ nativeEvent: { x: 1, y: 2, pageX: 10, pageY: 20, altKey: false, ctrlKey: true, metaKey: false, shiftKey: false, button: 2 } });
  expect(onContextMenu).toHaveBeenCalledWith({ id: "row", position: { x: 1, y: 2 }, windowPosition: { x: 10, y: 20 }, modifiers: { alt: false, control: true, meta: false, shift: false } });
});
test("sidebar data items nest children under groups and counts, and serialize them flat for the outline", async () => {
  const onSelectionChange = vi.fn();
  const items = [{ id: "repo", label: "Repo", group: true, children: [{ id: "changes", label: "Changes", count: 5 }, { id: "history", label: "History" }] },
    { id: "remotes", label: "Remotes", group: true, children: [{ id: "origin", label: "origin", children: [{ id: "origin/main", label: "main" }] }] }];
  await mount(React.createElement(Sidebar, { items, selectedId: "changes", collapsedIds: ["remotes"], onSelectionChange }));
  const native = rendered.root.findByType("Sidebar").props;
  expect(JSON.parse(native.itemsJson)).toEqual([
    { id: "repo", title: "Repo", selectable: false, group: true }, { id: "changes", title: "Changes", selectable: true, count: 5, parentId: "repo" },
    { id: "history", title: "History", selectable: true, parentId: "repo" }, { id: "remotes", title: "Remotes", selectable: false, group: true },
    { id: "origin", title: "origin", selectable: true, parentId: "remotes" }, { id: "origin/main", title: "main", selectable: true, parentId: "origin" }]);
  expect(native.collapsedIdsJson).toBe('["remotes"]');
  await expect(mount(React.createElement(Sidebar, { items, selectedId: "repo", onSelectionChange }))).rejects.toThrow("Selected sidebar ID must identify a selectable row");
  await expect(mount(React.createElement(Sidebar, { items: [{ id: "g", label: "G", group: true, selectable: true }], selectedId: null, onSelectionChange }))).rejects.toThrow("Sidebar group rows are not selectable");
  for (const count of [-1, 1.5, "3"]) await expect(mount(React.createElement(Sidebar, { items: [{ id: "a", label: "A", count } as never], selectedId: null, onSelectionChange }))).rejects.toThrow("Sidebar count must be a non-negative integer");
  await expect(mount(React.createElement(Sidebar, { items: [{ id: "a", label: "A", children: "x" } as never], selectedId: null, onSelectionChange }))).rejects.toThrow("Expected sidebar items array");
  await expect(mount(React.createElement(Sidebar, { items, selectedId: null, collapsedIds: "remotes", onSelectionChange } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("sidebar reports the user's expansion toggles and double-clicks", async () => {
  const onExpandedChange = vi.fn(), onDoubleClick = vi.fn(), onError = vi.fn();
  await mount(React.createElement(Sidebar, { items: [{ id: "g", label: "G", group: true, children: [{ id: "a", label: "A" }] }], selectedId: null, onSelectionChange: vi.fn(), onExpandedChange, onDoubleClick, onError }));
  const native = rendered.root.findByType("Sidebar").props;
  expect(native.collapsedIdsJson).toBe("");
  native.onSidebarExpandedChange({ nativeEvent: { id: "g", expanded: false } }); expect(onExpandedChange).toHaveBeenCalledWith({ id: "g", expanded: false });
  native.onSidebarDoubleClick({ nativeEvent: { id: "a" } }); expect(onDoubleClick).toHaveBeenCalledWith({ id: "a" });
  native.onSidebarExpandedChange({ nativeEvent: { id: "g", expanded: "no" } }); native.onSidebarDoubleClick({ nativeEvent: { id: "" } });
  expect(onError).toHaveBeenCalledTimes(2); expect(onExpandedChange).toHaveBeenCalledTimes(1); expect(onDoubleClick).toHaveBeenCalledTimes(1);
  await expect(mount(React.createElement(Sidebar, { items: [], selectedId: null, onSelectionChange: vi.fn(), onDoubleClick: "x" } as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("sidebar multiple selection takes selectedIds and reports every selected ID", async () => {
  const onSelectionChange = vi.fn(), onError = vi.fn();
  const items = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C", selectable: false }];
  await mount(React.createElement(Sidebar, { items, selectedIds: ["a", "b"], onSelectionChange, onError }));
  const native = rendered.root.findByType("Sidebar").props;
  expect(native.allowsMultipleSelection).toBe(true); expect(native.selectedIdsJson).toBe('["a","b"]');
  await act(async () => native.onSidebarSelectionChange({ nativeEvent: { id: "b", idsJson: '["a","b"]' } }));
  expect(onSelectionChange).toHaveBeenCalledWith({ id: "b", ids: ["a", "b"] });
  native.onSidebarSelectionChange({ nativeEvent: { id: "a", idsJson: '["a","c"]' } }); native.onSidebarSelectionChange({ nativeEvent: { id: "a", idsJson: "not json" } });
  expect(onError).toHaveBeenCalledTimes(2); expect(onSelectionChange).toHaveBeenCalledTimes(1);
  await expect(mount(React.createElement(Sidebar, { items, selectedIds: ["a"], selectedId: "a", onSelectionChange } as never))).rejects.toThrow("Use either selectedId or selectedIds");
  await expect(mount(React.createElement(Sidebar, { items, onSelectionChange } as never))).rejects.toThrow("Use either selectedId or selectedIds");
  await expect(mount(React.createElement(Sidebar, { items, selectedIds: ["c"], onSelectionChange }))).rejects.toThrow("Selected sidebar ID must identify a selectable row");
  await expect(mount(React.createElement(Sidebar, { items, selectedIds: ["a", "a"], onSelectionChange }))).rejects.toThrow("Selected sidebar IDs must be unique");
});
test("custom sidebar rows nest by parentId, mark groups, show counts and take their own reported width", async () => {
  const onError = vi.fn();
  await mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), onError, children: [
    React.createElement(SidebarItem, { key: "s", id: "section", group: true }, "Stashes"),
    React.createElement(SidebarItem, { key: "r", id: "row", parentId: "section", count: 2 }, "stash@{0}")] }));
  const [section, row] = rendered.root.findAllByType("SidebarItem").map((item: { props: Record<string, unknown> }) => item.props);
  expect(section).toMatchObject({ group: true, selectable: false, parentId: "", count: -1 });
  expect(row).toMatchObject({ group: false, selectable: true, parentId: "section", count: 2 });
  await act(async () => rendered.root.findByType("Sidebar").props.onSidebarRowLayout({ nativeEvent: { width: 288 } }));
  await act(async () => (row.onSidebarItemLayout as (event: unknown) => void)({ nativeEvent: { width: 250 } }));
  expect(rendered.root.findAllByType("SidebarItem")[1].props.style).toEqual([undefined, { width: 250 }]);
  expect(rendered.root.findAllByType("SidebarItem")[0].props.style).toEqual([undefined, { width: 288 }]);
  await expect(mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), children: React.createElement(SidebarItem, { id: "row", parentId: "missing" }) }))).rejects.toThrow("Sidebar parentId must identify an earlier row");
  await expect(mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), children: React.createElement(SidebarItem, { id: "row", group: true, selectable: true }) }))).rejects.toThrow("Sidebar group rows are not selectable");
  await expect(mount(React.createElement(Sidebar, { selectedId: null, onSelectionChange: vi.fn(), children: React.createElement(SidebarItem, { id: "row", count: -2 }) }))).rejects.toThrow("Sidebar count must be a non-negative integer");
});
test("glass checks OS capability and preserves children without injecting error text", async () => {
  platform.Version = "15.0"; expect(getGlassAvailability()).toEqual({ available: false, reason: "host-restriction" });
  const onError = vi.fn(); await mount(React.createElement(GlassView, { onError }, "Content"));
  expect(rendered.root.findByType("View").children).toEqual(["Content"]); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_UNAVAILABLE" }));
});
test("symbols accept style arrays and report only errors for the current symbol", async () => {
  const onError = vi.fn(); await mount(React.createElement(SFSymbol, { name: "doc", size: 32, style: [{ opacity: 0.5 }], onError }));
  const native = rendered.root.findByType("SFSymbol").props; expect(native.style).toEqual([{ height: 32, width: 32 }, [{ opacity: 0.5 }]]);
  native.onSymbolError({ nativeEvent: { name: "old", message: "old error" } }); expect(onError).not.toHaveBeenCalled();
  native.onSymbolError({ nativeEvent: { name: "doc", message: "missing" } }); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_NOT_FOUND" }));
});
test("swipe actions serialize validated actions and report only known IDs", async () => {
  const onAction = vi.fn(), onError = vi.fn();
  const archive = { id: "archive", title: "Archive", symbol: "archivebox", color: "#2E7D5B", dismisses: true }, snooze = { id: "snooze", title: "Snooze", symbol: "clock", color: "#C98A1BFF" };
  await mount(React.createElement(SwipeActions, { leadingActions: [archive], trailingActions: [snooze], onAction, onError }, "Row"));
  const native = rendered.root.findByType("SwipeActions").props;
  expect(JSON.parse(native.leadingActionsJson)).toEqual([archive]); expect(JSON.parse(native.trailingActionsJson)).toEqual([{ ...snooze, dismisses: false }]);
  native.onSwipeAction({ nativeEvent: { actionId: "snooze" } }); expect(onAction).toHaveBeenCalledWith("snooze");
  native.onSwipeAction({ nativeEvent: { actionId: "gone" } }); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "E_INVALID_DATA" })); expect(onAction).toHaveBeenCalledTimes(1);
  expect(() => SwipeActions({ onAction, leadingActions: [{ ...archive, color: "green" }] })).toThrow("Swipe action colors");
  expect(() => SwipeActions({ onAction, leadingActions: [archive], trailingActions: [archive] })).toThrow("Duplicate swipe action ID");
});

test("swipe actions require a callback and arrays at the public boundary", async () => {
  const action = { id: "archive", title: "Archive", symbol: "archivebox.fill", color: "#3E8E63" };
  for (const props of [
    { leadingActions: [action] },
    { onAction: null },
    { onAction: "not a callback" },
    { onAction: () => {}, leadingActions: null },
    { onAction: () => {}, trailingActions: {} },
  ]) {
    await expect(mount(React.createElement(SwipeActions, props as never))).rejects.toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  }
});

test("swipe callbacks stop at unmount and platform fallbacks retain children", async () => {
  const onAction = vi.fn(), onError = vi.fn();
  const action = { id: "archive", title: "Archive", symbol: "archivebox.fill", color: "#3E8E63" };
  await mount(React.createElement(SwipeActions, { leadingActions: [action], onAction, onError }));
  const native = rendered.root.findByType("SwipeActions").props;
  await act(async () => { rendered.unmount(); rendered = undefined; });
  native.onSwipeAction({ nativeEvent: { actionId: "archive" } });
  expect(onAction).not.toHaveBeenCalled();
  for (const [os, present, code] of [["windows", true, "E_UNSUPPORTED_PLATFORM"], ["macos", false, "E_MODULE_UNAVAILABLE"]] as const) {
    platform.OS = os; registered.mockReturnValue(present); onError.mockClear();
    await mount(React.createElement(SwipeActions, { leadingActions: [action], onAction, onError, children: "Row" }));
    expect(rendered.root.findByType("View").props.children).toBe("Row");
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code }));
    await act(async () => { rendered.unmount(); rendered = undefined; });
  }
});
