import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { formatAccelerator, type Accelerator } from "@legendapp/spark-desktop-app/src/contracts/accelerator";
import type { MenuLocation, MenuPlacement, MenuRole, MenuTarget, MenuWireItem } from "@legendapp/spark-desktop-app/src/contracts/menu";
import type { NativeMenuItem } from "@legendapp/spark-windows-shell";
function matches(item: MenuWireItem, target: MenuTarget): boolean {
  return "id" in target ? (item._sparkIdentity ?? item.id) === target.id : "role" in target ? item.role === target.role : !!item.target && "menu" in item.target && item.target.menu === target.menu;
}
function insertion(items: MenuWireItem[], placement?: MenuWireItem["placement"]): number {
  if (!placement) { const end = items.findIndex(item => item._sparkEnd); return end < 0 ? items.length : end; }
  const target = placement.before ?? placement.after!;
  const index = items.findIndex(item => matches(item, target));
  if (index < 0) throw new SparkError("E_NOT_FOUND", "Menu placement target was not found");
  return index + (placement.after ? 1 : 0);
}
function locate(items: MenuWireItem[], target: MenuTarget, recursive: boolean): { items: MenuWireItem[]; item: MenuWireItem } | undefined {
  for (const item of items) {
    if (matches(item, target)) return { items, item };
    if (recursive && item.items) { const found = locate(item.items, target, true); if (found) return found; }
  }
}
/** Compose fresh snapshots by stable IDs/semantic targets; failed proposals never mutate live owners. Contributions go into `result`. */
export function composeWindowsMenus(owners: ReadonlyMap<string, readonly MenuWireItem[]>, result: MenuWireItem[] = []): MenuWireItem[] {
  function merge(into: MenuWireItem[], inputs: readonly MenuWireItem[], root: boolean) {
    for (const input of inputs) {
      const found = input.target || input.id ? locate(into, input.target ?? { id: input.id! }, !!input.target && !root) : undefined;
      const target = found?.item, siblings = found?.items ?? into;
      if (input.target && !target && !(root && "menu" in input.target)) throw new SparkError("E_NOT_FOUND", `Menu target for ${input.id} was not found`);
      if (target && input.items) {
        if (!target.items) throw new SparkError("E_INVALID_ARGUMENT", "Submenu target is not a submenu");
        const { items: children, id, target: identity, placement, ...presentation } = input;
        Object.assign(target, presentation);
        merge(target.items, children, false);
        if (placement) {
          const old = siblings.indexOf(target), position = insertion(siblings, placement);
          siblings.splice(old, 1); siblings.splice(position - (old < position ? 1 : 0), 0, target);
        }
      } else {
        // Overlays keep the owner identity and the role AppKit would retain, so later placements still resolve semantic anchors.
        const item = { ...input, ...(target ? { _sparkIdentity: target._sparkIdentity ?? target.id } : {}), ...(target?.role && !input.role ? { role: target.role } : {}), ...(input.items ? { items: [] as MenuWireItem[] } : {}) };
        if (input.items) merge(item.items!, input.items, false);
        const index = target ? siblings.indexOf(target) : -1;
        const position = input.placement || index < 0 ? insertion(siblings, input.placement) : index;
        if (index >= 0) siblings.splice(index, 1);
        siblings.splice(position - (index >= 0 && index < position ? 1 : 0), 0, item);
      }
    }
  }
  for (const items of owners.values()) merge(result, items, true);
  return result;
}

const labels: Partial<Record<MenuRole, string>> = {
  new: "New", open: "Open…", save: "Save", saveAs: "Save as…", clearRecentDocuments: "Clear recent", settings: "Settings", quit: "Exit",
  undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", selectAll: "Select all",
  minimize: "Minimize", zoom: "Maximize", close: "Close window", toggleFullscreen: "Full screen", about: "About",
};
const control = 1 << 18, shift = 1 << 17, win = 1 << 20;
const roleShortcuts: Partial<Record<MenuRole, Accelerator>> = {
  new: { key: "n", modifiers: control }, open: { key: "o", modifiers: control }, save: { key: "s", modifiers: control }, saveAs: { key: "s", modifiers: control | shift }, settings: { key: ",", modifiers: control },
  undo: { key: "z", modifiers: control }, redo: { key: "y", modifiers: control }, cut: { key: "x", modifiers: control }, copy: { key: "c", modifiers: control }, paste: { key: "v", modifiers: control }, selectAll: { key: "a", modifiers: control },
  close: { key: "w", modifiers: control }, toggleFullscreen: { key: "\uf70e", modifiers: 0 },
};
/** They act on what has the keyboard, which knows their shortcuts itself. */
const editing: readonly string[] = ["undo", "redo", "cut", "copy", "paste", "selectAll"];
/** The roles that Spark has a command for on Windows. The others mark a place until an app fills it. */
const commands: readonly string[] = [...editing, "close", "minimize", "zoom", "toggleFullscreen", "quit", "about"];
const macOnly: readonly string[] = ["services", "hide", "hideOthers", "showAll"];

const separator = (): MenuWireItem => ({ separator: true });
const end = (): MenuWireItem => ({ separator: true, hidden: true, _sparkEnd: true });
const command = (role: MenuRole, options: MenuWireItem = {}): MenuWireItem => ({ id: `role:${role}`, role, _sparkRole: role, enabled: true, hidden: !commands.includes(role), ...options });
const root = (menu: MenuLocation, title: string, items: MenuWireItem[]): MenuWireItem => ({ id: `menu:${menu}`, title, target: { menu }, enabled: true, items });
const defaultMenus = (appName: string): MenuWireItem[] => [
  root("file", "File", [
    command("new"), command("open"), command("clearRecentDocuments"), separator(), command("save"), command("saveAs"), end(),
    separator(), command("close"), separator(), command("settings"), separator(), command("quit"),
  ]),
  root("edit", "Edit", [command("undo"), command("redo"), separator(), command("cut"), command("copy"), command("paste"), separator(), command("selectAll"), end()]),
  root("view", "View", [end(), separator(), command("toggleFullscreen")]),
  end(),
  // The caption buttons and snap layouts do this, so the menu only shows when an app adds to it.
  root("window", "Window", [command("minimize", { hidden: true }), command("zoom", { hidden: true }), end()]),
  root("help", "Help", [end(), separator(), command("about", { title: `About ${appName}` })]),
];

const near = (placement: MenuPlacement | undefined) => placement?.before ?? placement?.after;
const roleOf = (target: MenuTarget | undefined) => (target && "role" in target ? target.role : undefined);
const isMenu = (target: MenuTarget | undefined, menu: MenuLocation) => !!target && "menu" in target && target.menu === menu;

/** What an item for the macOS menu bar is on Windows. */
function forWindows(item: MenuWireItem): MenuWireItem {
  const role = item.role ?? roleOf(item.target);
  // Still there for items that are placed beside it.
  if (role && macOnly.includes(role)) return { ...item, target: undefined, placement: undefined, hidden: true };
  const nearRole = roleOf(near(item.placement)), { shortcut } = item;
  return {
    ...item,
    ...(nearRole && macOnly.includes(nearRole) && { placement: undefined }),
    ...(item.role && { _sparkRole: item.role, hidden: item.hidden || !commands.includes(item.role) }),
    ...(shortcut && shortcut.modifiers & win && { shortcut: { ...shortcut, modifiers: (shortcut.modifiers & ~win) | control } }),
    ...(item.items && { items: item.items.map(forWindows) }),
  };
}
/** Windows has no app menu. About and updates are in Help, and the rest is at the end of File. */
function fromAppMenu({ id, items = [], _sparkOwner }: MenuWireItem): MenuWireItem[] {
  const file: MenuWireItem[] = [], help: MenuWireItem[] = [], helpIds = new Set<string>();
  for (const item of items) {
    if (item.separator) continue;
    const role = item.role ?? roleOf(item.target), target = role && !item.hidden ? { role } : item.target;
    const beside = near(item.placement), besideRole = roleOf(beside), besideHelp = beside && "id" in beside && helpIds.has(beside.id);
    if (role ? role === "about" : besideRole === "about" || besideHelp || /\bupdates?\b/i.test(item.title ?? "")) {
      if (item.id) helpIds.add(item.id);
      help.push({ ...item, target, placement: besideHelp ? item.placement : undefined });
    } else {
      const elsewhere = besideRole === "about" || besideHelp;
      file.push({ ...item, target, placement: item.placement && !elsewhere ? item.placement : role ? undefined : { before: { role: "settings" } } });
    }
  }
  const part = (menu: MenuLocation, items: MenuWireItem[]) => ({ id, target: { menu }, items, _sparkOwner });
  return [part("file", file), part("help", help)];
}
function forWindowsBar(item: MenuWireItem): MenuWireItem[] {
  if (isMenu(item.target, "app")) return fromAppMenu(item);
  // File and Edit stay first and Help last, wherever macOS has them.
  if ((["file", "edit", "help"] as const).some(menu => isMenu(item.target, menu))) return [{ ...item, placement: undefined }];
  return [isMenu(near(item.placement), "app") ? { ...item, placement: { after: { menu: "file" } } } : item];
}

/** What choosing an item does: a command of Windows' own, or the action of the owner that published it. */
export type MenuCommand = { role: MenuRole } | { ownerId: string; itemId: string };
export interface WindowsMenuBar { items: NativeMenuItem[]; commands: ReadonlyMap<string, MenuCommand>; shortcuts: (Accelerator & { itemKey: string })[] }

const keyLabels: Record<string, string> = { Escape: "Esc", PageUp: "Page Up", PageDown: "Page Down", Plus: "+" };
const shortcutLabel = (shortcut: Accelerator) => formatAccelerator(shortcut).replace(/[^+]+$/, key => keyLabels[key] ?? key);
/** The letters that choose the items after Alt: for each the first free one that starts one of its words, or else any of its letters. */
function withAccessKeys(items: NativeMenuItem[]): NativeMenuItem[] {
  const used = new Set<string>();
  return items.map(item => {
    if (item.type === "separator") return item;
    const words = item.label.match(/[\p{L}\p{N}]+/gu) ?? [];
    const accessKey = [...words.map(word => word[0]), ...words.join("")].map(letter => letter.toLocaleUpperCase()).find(letter => letter.length === 1 && !used.has(letter));
    if (accessKey) used.add(accessKey);
    return { ...item, accessKey };
  });
}

/** The menu bar for what an app's owners publish, with the menus that every Windows app has. An app without menus has no bar. */
export function windowsMenuBar(owners: ReadonlyMap<string, readonly MenuWireItem[]>, appName: string): WindowsMenuBar {
  const bar = { commands: new Map<string, MenuCommand>(), items: [] as NativeMenuItem[], shortcuts: [] as WindowsMenuBar["shortcuts"] };
  if (![...owners.values()].some(items => items.length)) return bar;
  const published = [...owners].map(([id, items]) => [id, items.map(forWindows).flatMap(forWindowsBar)] as const);
  let sequence = 0;
  function show(items: readonly MenuWireItem[], enabledAbove: boolean): NativeMenuItem[] {
    const result: NativeMenuItem[] = [];
    let divided = false;
    for (const item of items) {
      if (item.hidden) continue;
      if (item.separator) { divided = result.length > 0; continue; }
      const key = `item:${++sequence}`, label = item.title ?? labels[item.role!] ?? "", enabled = item.enabled !== false;
      let shown: NativeMenuItem;
      if (item.items) {
        const children = show(item.items, enabledAbove && enabled);
        if (!children.length) continue;
        shown = { key, type: "submenu", label, enabled, items: children };
      } else {
        const shortcut = item.shortcut ?? (item.role && roleShortcuts[item.role]);
        shown = { key, type: item.checked === undefined ? "action" : item.radio ? "radio" : "checkbox", label, enabled, checked: item.mixed ? "mixed" : item.checked, shortcut: shortcut && shortcutLabel(shortcut) };
        bar.commands.set(key, item._sparkRole ? { role: item._sparkRole } : { ownerId: item._sparkOwner!, itemId: item.id! });
        if (shortcut && enabledAbove && enabled && !editing.includes(item._sparkRole!)) bar.shortcuts.push({ ...shortcut, itemKey: key });
      }
      if (divided) result.push({ key: `item:${++sequence}`, type: "separator", label: "", enabled: false });
      divided = false;
      result.push(shown);
    }
    return withAccessKeys(result);
  }
  bar.items = show(composeWindowsMenus(new Map(published), defaultMenus(appName)), true);
  return bar;
}
