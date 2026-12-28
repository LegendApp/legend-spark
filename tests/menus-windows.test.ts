import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("react-native", () => import("./fixtures/react-native-windows"));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Utilities/SceneTracker", () => ({ default: { getActiveScene: () => ({ name: "main" }) } }));
vi.mock("@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter", () => ({ default: { addListener: () => ({ remove() {} }) } }));
const { quit } = vi.hoisted(() => ({ quit: vi.fn(async () => {}) }));
vi.mock("@legendapp/spark-desktop-app/src/api", () => ({ getAppContext: async () => ({ name: "Notes", version: "2.1.0" }), quit }));
vi.mock("../packages/native-menu/src/published-menus", () => import("../packages/native-menu/src/published-menus.windows"));
vi.mock("../packages/desktop-shortcuts/src/NativeDesktopShortcuts", () => import("../packages/desktop-shortcuts/src/NativeDesktopShortcuts.windows"));

import type { MenuItem, MenuOptions, MenuRootItem } from "../packages/native-menu/src/api";
import { DeviceEventEmitter, nativeModules, shell } from "./fixtures/react-native-windows";
const publish = vi.fn(async (_json: string) => {}), edit = vi.fn(async () => {}), window = vi.fn(), rules = new Map<string, any[]>();
nativeModules.NativeMenu = { publish, addListener() {}, removeListeners() {} };
nativeModules.NativeDesktopWindowManager = { call: async (method: string, args: string) => { window(method, JSON.parse(args)); return JSON.stringify(method === "info" ? { fullscreen: false, maximized: true } : null); } };
Object.assign(shell, { edit, setKeyRules: async (id: string, json: string) => { const value = JSON.parse(json); if (value.length) rules.set(id, value); else rules.delete(id); } });

const { createMenu, getMenuAvailability } = await import("../packages/native-menu/src/api");
const { registerShortcut } = await import("../packages/desktop-shortcuts/src/index");
const { addKeyboardListener } = await import("../packages/windows-shell/src");
const menus: { remove(): Promise<void> }[] = [];
async function create(options: Partial<MenuOptions> & { items: readonly MenuRootItem[] }) { const menu = await createMenu({ id: `menu-${menus.length}`, ...options }); menus.push(menu); return menu; }
const root = (label: string, items: readonly MenuItem[], more: object = {}): MenuRootItem => ({ type: "submenu", id: label.toLowerCase(), label, items, ...more });
const file = (items: readonly MenuItem[]) => root("File", items, { target: { menu: "file" } });
const action = (id: string, more: object = {}): MenuItem => ({ type: "action", id, label: id, ...more });
interface Shown { accessKey?: string; checked?: unknown; enabled: boolean; items?: Shown[]; key: string; label: string; shortcut?: string; type: string }
const bar = (): Shown[] => JSON.parse(publish.mock.calls.at(-1)![0]);
const items = (menu: string) => bar().find(({ label }) => label === menu)?.items ?? [];
const labels = (menu: string) => items(menu).map(({ label, type }) => type === "separator" ? "-" : label);
async function choose(menu: string, label: string, windowId = "main") { DeviceEventEmitter.emit("sparkWindowsMenuBar", { key: items(menu).find(item => item.label === label)!.key, windowId }); await new Promise(resolve => setTimeout(resolve, 0)); }
const control = 1 << 18, shift = 1 << 17, alt = 1 << 19;
const press = (key: string, modifiers: number, more: object = {}) => DeviceEventEmitter.emit("sparkWindowsKey", { type: "down", key, keyCode: 0, modifiers, windowId: "main", consumed: true, captured: false, repeated: false, ...more });

beforeEach(() => { for (const mock of [publish, edit, window, quit]) mock.mockClear(); });
afterEach(async () => { for (const menu of menus.splice(0)) await menu.remove(); vi.restoreAllMocks(); });

test("an app's menus join the ones every Windows app has, and an app without menus has no bar", async () => {
  const menu = await create({ items: [
    root("Notes", [action("Settings…", { target: { role: "settings" } }), action("Check for updates…", { placement: { after: { role: "about" } } }), action("Account"), { type: "role", id: "hide", role: "hide" }], { target: { menu: "app" } }),
    file([action("Open…", { target: { role: "open" } }), action("Recent", { placement: { after: { role: "open" } } }), action("Export")]),
    root("Insert", [action("Table")], { placement: { after: { menu: "edit" } } }),
  ] });
  expect(bar().map(({ accessKey, label }) => [label, accessKey])).toEqual([["File", "F"], ["Edit", "E"], ["Insert", "I"], ["View", "V"], ["Help", "H"]]);
  expect(labels("File")).toEqual(["Open…", "Recent", "-", "Export", "-", "Close window", "-", "Account", "Settings…", "-", "Exit"]);
  expect(labels("Edit")).toEqual(["Undo", "Redo", "-", "Cut", "Copy", "Paste", "-", "Select all"]);
  expect(labels("Help")).toEqual(["Check for updates…", "-", "About Notes"]);
  expect(items("File").filter(({ shortcut }) => shortcut).map(({ label, shortcut }) => [label, shortcut])).toEqual([["Open…", "Ctrl+O"], ["Close window", "Ctrl+W"], ["Settings…", "Ctrl+,"]]);
  await menu.update({ items: [] }); expect(bar()).toEqual([]); expect(rules.size).toBe(0);
});

test("choosing an item runs its owner's action or Windows' own command in that window", async () => {
  const first = vi.fn(), second = vi.fn();
  await create({ items: [file([action("Export")])], onAction: first });
  await create({ items: [root("Tools", [action("Build"), { type: "role", id: "zoom", role: "zoom" }])], onAction: second });
  await choose("File", "Export"); expect(first).toHaveBeenCalledWith({ type: "action", itemId: "Export" }); expect(second).not.toHaveBeenCalled();
  await choose("Tools", "Build"); expect(second).toHaveBeenCalledWith({ type: "action", itemId: "Build" });
  await choose("Tools", "Maximize", "doc"); expect(window.mock.calls).toEqual([["info", { id: "doc" }], ["unmaximize", { id: "doc" }]]);
  window.mockClear(); await choose("View", "Full screen"); expect(window).toHaveBeenLastCalledWith("fullscreen", { enabled: true, id: "main" });
  await choose("File", "Close window", "doc"); expect(window).toHaveBeenLastCalledWith("close", { id: "doc" });
  await choose("Edit", "Paste"); expect(edit).toHaveBeenCalledWith("paste");
  await choose("File", "Exit"); expect(quit).toHaveBeenCalledOnce();
});

test("menu shortcuts run once per press, and never take the editing keys from a text field", async () => {
  const onAction = vi.fn();
  await create({ items: [file([action("Export", { shortcut: "Cmd+Shift+E" }), action("Off", { shortcut: "Ctrl+J", disabled: true })])], onAction });
  const claimed = () => [...rules.values()].flat().map(({ key, modifiers }) => [key, modifiers]);
  // Cmd stands for Ctrl, the key that Windows apps use.
  expect(claimed()).toEqual([["e", control | shift], ["w", control], ["\uf70e", 0]]);
  press("e", control | shift); press("e", control | shift, { repeated: true }); press("e", control | shift, { windowId: "" }); press("e", control);
  expect(onAction).toHaveBeenCalledOnce();
});

test("a registered shortcut comes before the menu's, and a window's own before one for every window", async () => {
  const onAction = vi.fn(), everywhere = vi.fn(), here = vi.fn(), repeating = vi.fn();
  await create({ items: [file([action("Bold", { shortcut: "Ctrl+B" })])], onAction });
  const all = await registerShortcut("Ctrl+B", everywhere), own = await registerShortcut("Ctrl+B", here, { windowId: "doc" }), held = await registerShortcut("Ctrl+Alt+Up", repeating, { repeat: true });
  expect([...rules.values()].flat().filter(({ beforeText }) => beforeText)).toHaveLength(3);
  await expect(registerShortcut("Ctrl+B", () => {})).rejects.toMatchObject({ code: "E_BUSY" });
  press("b", control, { windowId: "doc" }); expect(here).toHaveBeenCalledOnce();
  press("b", control); press("b", control, { repeated: true }); expect(everywhere).toHaveBeenCalledOnce();
  for (const repeated of [false, true]) press("\uf700", control | alt, { repeated }); expect(repeating).toHaveBeenCalledTimes(2);
  expect(onAction).not.toHaveBeenCalled();
  for (const shortcut of [all, own, held]) await shortcut.remove();
  press("b", control); expect(onAction).toHaveBeenCalledOnce(); expect(everywhere).toHaveBeenCalledOnce();
});

test("keys that no command takes still reach the keyboard's listeners", async () => {
  const listener = vi.fn(), subscription = await addKeyboardListener("down", listener);
  press("b", control, { consumed: false }); expect(listener).toHaveBeenCalledWith(expect.objectContaining({ consumed: false, key: "b" }));
  await subscription.remove();
});

test("Windows says what its menus can do, and rejects the rest before it changes them", async () => {
  expect(getMenuAvailability()).toEqual({ available: true });
  for (const feature of ["hiddenItems", "alternates", "mixedState"] as const) expect(getMenuAvailability(feature)).toEqual({ available: true });
  for (const feature of ["lifecycle", "helpSearch", "icons"] as const) expect(getMenuAvailability(feature)).toEqual({ available: false, reason: "host-restriction" });
  const requests: Partial<MenuOptions>[] = [{ items: [file([action("x", { icon: { type: "symbol", name: "folder" } })])] }, { items: [file([])], onOpen() {} }, { items: [file([{ type: "slider", id: "x", label: "x", min: 0, max: 1, value: 0 } as never])] }];
  for (const request of requests) await expect(create(request as never)).rejects.toMatchObject({ code: "E_UNSUPPORTED_OPTION" });
  expect(publish).not.toHaveBeenCalled();
});

test("alternates are items of their own, checkboxes can be mixed, and hidden items stay away", async () => {
  await create({ items: [root("Tools", [
    action("Open", { shortcut: "Cmd+O" }), action("Open all", { alternate: true, shortcut: "Cmd+Alt+O" }), action("Gone", { hidden: true }), root("Empty", []),
    { type: "separator" }, { type: "separator" }, { type: "checkbox", id: "bold", label: "Bold", checked: "mixed" }, { type: "checkbox", id: "wrap", label: "Wrap", checked: true }, { type: "separator" },
  ])] });
  expect(items("Tools").map(({ checked, label, shortcut, type }) => type === "separator" ? "-" : [label, shortcut, checked])).toEqual([["Open", "Ctrl+O", undefined], ["Open all", "Ctrl+Alt+O", undefined], "-", ["Bold", undefined, "mixed"], ["Wrap", undefined, true]]);
});

test("an invalid contribution leaves the last good menus, and one that is removed gives back what it replaced", async () => {
  await create({ items: [root("Tools", [action("Build")])] });
  publish.mockClear();
  await expect(create({ items: [root("Bound", [], { target: { id: "missing" } })] })).rejects.toMatchObject({ code: "E_NOT_FOUND" }); expect(publish).not.toHaveBeenCalled();
  const overlay = await createMenu({ id: "overlay", items: [root("Tools", [action("Build", { label: "Compile" }), action("Run")])] });
  expect(labels("Tools")).toEqual(["Compile", "Run"]);
  await overlay.remove(); expect(labels("Tools")).toEqual(["Build"]);
});

test("a command that fails is reported", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await create({ items: [file([])] });
  edit.mockRejectedValueOnce(new Error("No field")); await choose("Edit", "Copy");
  expect(error).toHaveBeenCalledWith(expect.objectContaining({ code: "E_NATIVE", message: "Menu command failed" }));
});
