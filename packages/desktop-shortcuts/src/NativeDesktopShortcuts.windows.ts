import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { Accelerator } from "@legendapp/spark-desktop-app/src/contracts/accelerator";
import { claimKeys, getShellAvailability, isKey, type KeyClaim } from "@legendapp/spark-windows-shell";
import { DeviceEventEmitter } from "react-native";
import type { Spec } from "./NativeDesktopShortcuts";

interface Shortcut extends Accelerator { id: string; windowId?: string; repeat?: boolean }
const shortcuts = new Map<string, Shortcut>();
const same = (left: Accelerator, right: Accelerator) => left.key === right.key && left.modifiers === right.modifiers;

let claim: Promise<KeyClaim> | undefined;
/** One claim for all of them, so that a window's own shortcut comes before one for every window. */
async function changed() {
  const rules = [...shortcuts.values()].map(({ key, modifiers, windowId }) => ({ key, modifiers, windowIds: windowId === undefined ? undefined : [windowId], allowExtraModifiers: false, beforeText: true }));
  if (claim) return (await claim).update(rules);
  claim = claimKeys(rules, { dispatch(event) {
    const matches = [...shortcuts.values()].filter(shortcut => isKey(event, shortcut) && (shortcut.windowId === undefined || shortcut.windowId === event.windowId));
    const match = matches.find(shortcut => shortcut.windowId !== undefined) ?? matches[0];
    if (match && (match.repeat || !event.repeated)) DeviceEventEmitter.emit("shortcut", { id: match.id });
    return match !== undefined;
  } });
  try { await claim; } catch (error) { claim = undefined; throw error; }
}
const native: Spec = {
  async call(method, args) {
    const shortcut = JSON.parse(args) as Shortcut;
    if (method === "remove") { if (shortcuts.delete(shortcut.id)) await changed(); return "null"; }
    if ([...shortcuts.values()].some(other => same(other, shortcut) && other.windowId === shortcut.windowId)) throw new SparkError("E_BUSY", "Shortcut already registered in this scope");
    shortcuts.set(shortcut.id, shortcut);
    try { await changed(); } catch (error) { shortcuts.delete(shortcut.id); throw error; }
    return "null";
  },
  addListener() {}, removeListeners() {},
};
export default getShellAvailability().available ? native : null;
