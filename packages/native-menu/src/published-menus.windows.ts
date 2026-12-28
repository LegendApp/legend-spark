import { getAppContext, quit } from "@legendapp/spark-desktop-app/src/api";
import { SparkError, invokeNative } from "@legendapp/spark-desktop-app/src/contracts";
import type { MenuRole, MenuWireItem } from "@legendapp/spark-desktop-app/src/contracts/menu";
import { claimKeys, edit, isKey, publishAppMenus, showAbout, type EditCommand, type KeyClaim } from "@legendapp/spark-windows-shell";
import { DeviceEventEmitter, TurboModuleRegistry, type TurboModule } from "react-native";
import type { PublishedMenus } from "./published-menus";
import { windowsMenuBar, type WindowsMenuBar } from "./windows-menus";

// Of `desktop-windows`, which is a package that apps can leave out.
const Windows = TurboModuleRegistry.get<TurboModule & { call(method: string, args: string): Promise<string> }>("NativeDesktopWindowManager");
async function callWindow(method: string, id: string, args: object = {}) { return JSON.parse(await invokeNative(() => Windows!.call(method, JSON.stringify({ ...args, id })))); }
async function runRole(role: MenuRole, windowId: string): Promise<void> {
  switch (role) {
    case "close": case "minimize": await callWindow(role, windowId); break;
    case "zoom": await callWindow((await callWindow("info", windowId)).maximized ? "unmaximize" : "maximize", windowId); break;
    case "toggleFullscreen": await callWindow("fullscreen", windowId, { enabled: !(await callWindow("info", windowId)).fullscreen }); break;
    case "about": await showAbout({}, windowId); break;
    case "quit": await quit(); break;
    default: await edit(role as EditCommand);
  }
}

let bar: WindowsMenuBar = { items: [], commands: new Map(), shortcuts: [] };
function choose(key: string, windowId: string): void {
  const command = bar.commands.get(key);
  if (!command) return;
  if (!("role" in command)) DeviceEventEmitter.emit("NativeMenuAction", command);
  else runRole(command.role, windowId).catch(cause => { console.error(new SparkError("E_NATIVE", "Menu command failed", { cause })); });
}

let claim: KeyClaim | undefined;
async function claimShortcuts(): Promise<void> {
  const rules = bar.shortcuts.map(({ key, modifiers }) => ({ key, modifiers, allowExtraModifiers: false }));
  if (claim) await claim.update(rules);
  else if (rules.length) claim = await claimKeys(rules, { order: "menus", dispatch(event) {
    const found = bar.shortcuts.find(shortcut => isKey(event, shortcut));
    if (found && event.windowId && !event.repeated) choose(found.itemKey, event.windowId);
    return found !== undefined;
  } });
}

// The bar of a window with the system's title bar.
DeviceEventEmitter.addListener("sparkWindowsMenuBar", ({ key, windowId }) => { choose(key, windowId); });

/** The same menus go to the system's title bars and to the ones that Spark draws. */
export async function composeMenus(owners: ReadonlyMap<string, readonly MenuWireItem[]>): Promise<PublishedMenus> {
  const next = windowsMenuBar(owners, (await getAppContext()).name);
  return { menus: next.items, async published() {
    bar = next;
    publishAppMenus({ choose, items: next.items });
    await claimShortcuts();
  } };
}
