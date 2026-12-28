import { expect, test } from "vitest";
import { bounds, jsonSnapshot, validateOptions } from "../packages/desktop-windows/src/validation";
import type { WindowOpenOptions } from "../packages/desktop-windows/src/types";
const base: WindowOpenOptions = { id: "editor", component: "Editor" };
test("window identities, creation-only fields and platform options reject before native effects", () => {
  for (const id of ["", "main", "../editor", "a".repeat(101)]) expect(() => validateOptions({ ...base, id }, "macos", true)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ ...base }, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ macos: { toolbar: { visible: true } } }, "windows", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ titleBarStyle: "overlay" }, "windows", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("bounds accept negative display-relative positions but reject nonfinite or unsupported geometry", () => {
  expect(() => bounds({ displayId: "secondary", x: -200, y: 10, width: 640, height: 480 })).not.toThrow();
  for (const width of [99, 20001, NaN, Infinity]) expect(() => bounds({ displayId: "one", x: 0, y: 0, width, height: 400 })).toThrow();
  expect(() => bounds({ displayId: "one", x: 0, y: 0, width: 500, height: 400, scale: 2 })).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("window sizes have consistent constraints, including explicit resets", () => {
  expect(() => validateOptions({ ...base, minSize: null, maxSize: null, size: { width: 100, height: 100 } }, "macos", true)).not.toThrow();
  expect(() => validateOptions({ ...base, minSize: { width: 700, height: 500 }, size: { width: 600, height: 600 } }, "macos", true)).toThrow();
  expect(() => validateOptions({ minSize: { width: 1000, height: 500 }, maxSize: { width: 900, height: 700 } }, "macos", false)).toThrow();
});
test("modal relationships require an ordinary window with a distinct parent", () => {
  for (const value of [{ modal: true }, { modal: true, parentId: "editor" }, { modal: true, parentId: "main", kind: "overlay" }]) expect(() => validateOptions({ ...base, ...value } as WindowOpenOptions, "macos", true)).toThrow();
  expect(() => validateOptions({ ...base, kind: "window", parentId: "main", modal: true }, "macos", true)).not.toThrow();
});
test("props are snapshotted without coercing invalid JSON values", () => {
  const source = { items: [{ count: 1 }], nullable: null }; const result = jsonSnapshot(source);
  source.items[0].count = 2; expect(result).toEqual({ items: [{ count: 1 }], nullable: null });
  const cyclic: any = {}; cyclic.self = cyclic;
  for (const props of [{ value: undefined }, { value: new Date() }, { value: NaN }, { value: new Array(2) }, cyclic, { [Symbol()]: 1 }]) expect(() => validateOptions({ ...base, props }, "macos", true)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("macOS groups reject unknown fields and override portable window levels", () => {
  expect(() => validateOptions({ alwaysOnTop: true, macos: { level: "normal" } }, "macos", false)).not.toThrow();
  expect(() => validateOptions({ macos: { titleBar: { typo: true } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ macos: { representedUri: "relative.txt" } }, "macos", false)).toThrow();
  expect(() => validateOptions({ macos: { representedUri: null, startupSplitView: null, titleBar: { controls: [] }, toolbar: { items: [] } } }, "macos", false)).not.toThrow();
});
test("titlebar tint accepts one hex color or a light/dark pair", () => {
  for (const tintColor of ["#ffffff", "#1a1b1ccc", { light: "#ffffffcc", dark: "#000000" }]) expect(() => validateOptions({ macos: { titleBar: { tintColor } } }, "macos", false)).not.toThrow();
  for (const tintColor of ["red", "rgba(0,0,0,0.5)", { light: "#ffffff" }, null]) expect(() => validateOptions({ macos: { titleBar: { tintColor } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ macos: { titleBar: { tintColor: { light: "#ffffff", dark: "#000000", auto: "#888888" } } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("titlebar material options that would be ignored without a material reject", () => {
  for (const titleBar of [{ blendingMode: "withinWindow" }, { materialState: "active" }, { material: "none", blendingMode: "withinWindow" }, { material: "glass", materialState: "active" }, { material: "none", tintColor: "#ffffff" }]) expect(() => validateOptions({ macos: { titleBar } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  for (const titleBar of [{ material: "sidebar", blendingMode: "withinWindow", materialState: "active" }, { tintColor: "#ffffff", materialState: "active" }, { material: "glass", tintColor: "#ffffff" }]) expect(() => validateOptions({ macos: { titleBar } } as never, "macos", false)).not.toThrow();
});
test("toolbar menus use shared menu IDs and numeric slider values", () => {
  const options = { macos: { toolbar: { items: [{ type: "menu", id: "view", items: [{ type: "slider", id: "zoom", label: "Zoom", min: 1, max: 10, value: 5 }] }] } } } as const;
  expect(() => validateOptions(options, "macos", false)).not.toThrow();
  expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "menu", id: "view", items: [{ type: "action", id: "a", label: "A", shortcut: "Cmd+A" }] }] } } } as unknown as Parameters<typeof validateOptions>[0], "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "segmented", id: "view", value: "", segments: [{ value: "", label: "Empty" }, { value: "", label: "Duplicate" }] }] } } }, "macos", false)).toThrow();
});

test("toolbar popups need options, a known value and action-only items", () => {
  const popup = { type: "popup", id: "branch", value: "main", options: [{ value: "main", label: "main" }] };
  expect(() => validateOptions({ macos: { toolbar: { items: [{ ...popup, items: [{ type: "separator" }, { type: "action", id: "new", label: "New" }], width: 160, tooltip: "Branch", disabled: true }] } } } as never, "macos", false)).not.toThrow();
  for (const bad of [{ options: [] }, { value: "dev" }, { items: [{ type: "checkbox", id: "c", label: "C", checked: true }] }, { segments: [] }]) expect(() => validateOptions({ macos: { toolbar: { items: [{ ...popup, ...bad }] } } } as never, "macos", false)).toThrow();
  expect(() => validateOptions({ macos: { toolbar: { items: [{ ...popup, value: null }] } } } as never, "macos", false)).not.toThrow();
});

test("toolbar buttons reject unsupported sizing and digit styling before native effects", () => {
  for (const option of [{ width: 100 }, { width: undefined }, { monospacedDigits: true }, { monospacedDigits: false }]) {
    for (const opening of [true, false]) expect(() => validateOptions({ ...(opening ? base : {}), macos: { toolbar: { items: [{ type: "button", id: "button", ...option }] } } } as never, "macos", opening)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  }
  expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "menu", id: "menu", width: 100, items: [] }, { type: "label", id: "label", text: "Text", width: 100 }, { type: "search", id: "search", width: 100 }] } } }, "macos", false)).not.toThrow();
});
test("toolbar visibility cannot be undone by an items update in the same call", () => {
  for (const items of [[], [{ type: "button", id: "button" }]]) expect(() => validateOptions({ macos: { toolbar: { visible: false, items } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ macos: { toolbar: { visible: false } } }, "macos", false)).not.toThrow();
});

test("empty titlebar and toolbar symbols reject instead of falling back to labels", () => {
  for (const macos of [
    { titleBar: { controls: [{ id: "button", symbol: "" }] } },
    { toolbar: { items: [{ type: "button", id: "button", symbol: "" }] } },
  ]) expect(() => validateOptions({ macos } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
test("subtitles and toolbar progress items validate before native effects", () => {
  for (const subtitle of ["main ↑1 ↓2", ""]) expect(() => validateOptions({ macos: { subtitle } }, "macos", false)).not.toThrow();
  for (const subtitle of [null, 1, "a\0b"]) expect(() => validateOptions({ macos: { subtitle } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ macos: { subtitle: "main" } }, "windows", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  for (const item of [{}, { value: 0 }, { value: 1 }, { value: null }, { variant: "spinner", value: 0.5 }, { variant: "bar", width: 80 }]) expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "progress", id: "sync", ...item }] } } } as never, "macos", false)).not.toThrow();
  for (const item of [{ value: -0.1 }, { value: 1.5 }, { value: NaN }, { value: "0.5" }, { variant: "circle" }, { width: 0 }]) expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "progress", id: "sync", ...item }] } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ macos: { toolbar: { items: [{ type: "progress", id: "sync", disabled: true }] } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("window tabbing options validate before native effects", () => {
  for (const tabbing of [{}, { mode: "preferred" }, { mode: "disallowed" }, { mode: "automatic", identifier: "review" }]) expect(() => validateOptions({ macos: { tabbing } } as never, "macos", false)).not.toThrow();
  for (const tabbing of [null, { mode: "always" }, { identifier: "" }, { identifier: 1 }]) expect(() => validateOptions({ macos: { tabbing } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ macos: { tabbing: { group: "x" } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ macos: { tabbing: { mode: "preferred" } } }, "windows", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("a window opened behind another needs a window ID and macOS", () => {
  for (const showBehind of ["main", "notes"]) expect(() => validateOptions({ ...base, showBehind }, "macos", true)).not.toThrow();
  for (const showBehind of ["", "../notes", null, 1]) expect(() => validateOptions({ ...base, showBehind } as never, "macos", true)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
  expect(() => validateOptions({ ...base, showBehind: "main" }, "windows", true)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
  expect(() => validateOptions({ showBehind: "main" } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED_OPTION" }));
});
test("a startup split view can wait until its content is ready", () => {
  const startupSplitView = { sidebarWidth: 240, sidebarMinWidth: 180, contentMinWidth: 400, sidebarCollapsed: false, appearance: "dark", backgroundColor: "#111111", sidebarBackgroundColor: "#222222" };
  for (const waitsForReady of [true, false, undefined]) expect(() => validateOptions({ macos: { startupSplitView: { ...startupSplitView, waitsForReady } } } as never, "macos", false)).not.toThrow();
  expect(() => validateOptions({ macos: { startupSplitView: { ...startupSplitView, waitsForReady: "yes" } } } as never, "macos", false)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});
