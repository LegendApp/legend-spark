import { SparkError, type AsyncRegistration, type Subscription } from "@legendapp/spark-desktop-app/src/contracts";
import type { Accelerator } from "@legendapp/spark-desktop-app/src/contracts/accelerator";

import { modifierBits } from "./modifiers";
import { getShellAvailability, monitorKeyboard, onShellEvent, setKeyRules } from "../native/shell";

/** The event Spark sends on the Mac. Ctrl is `KeyCodes.MODIFIER_CONTROL`, and key codes are the Mac's. */
export type KeyboardEvent = Readonly<{ repeated: boolean; consumed: boolean; captured: boolean; windowId: string | null; key: string; keyCode: number; modifiers: number }>;
export type KeyboardEventListener = (event: KeyboardEvent) => void;
/** Windows acts on a key before JavaScript hears of it, so the keys that are commands are declared ahead. */
export interface KeyRule extends Accelerator { allowExtraModifiers: boolean; /** Even when a text field has the keyboard and needs the key itself. */ beforeText?: boolean; windowIds?: readonly string[]; excludedWindowIds?: readonly string[] }
/** Whether a consumed key was this one. It has the spelling of the rule it matched, and Caps Lock never changes a command. */
export const isKey = (event: KeyboardEvent, { key, modifiers }: Accelerator) => event.key === key && (event.modifiers & ~modifierBits.capsLock) === modifiers;
/** Runs a consumed key's command. Returns false when it has none, so that the next one can. */
type Dispatcher = (event: KeyboardEvent) => boolean;

type Entry = { type: "down" | "up"; listener: KeyboardEventListener; windowIds?: readonly string[] };
const entries = new Set<Entry>();
const owners = new Set<string>();
/** Who runs a key that several claimed: the first of these. App commands come before menu shortcuts, as on the Mac. */
type Order = "listeners" | "commands" | "menus";
const dispatchers: Record<Order, Set<Dispatcher>> = { listeners: new Set(), commands: new Set(), menus: new Set() };

function isKeyboardEvent(value: unknown): value is KeyboardEvent & { type: "down" | "up" } {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  return (event.type === "down" || event.type === "up") && typeof event.key === "string" && Number.isInteger(event.keyCode) && Number.isInteger(event.modifiers);
}
function report(cause: unknown) {
  console.error(new SparkError("E_NATIVE", "Keyboard listener failed", { cause }));
}
function receive(value: unknown) {
  if (!isKeyboardEvent(value)) return;
  const { type, ...event } = value;
  const windowId = event.windowId || null;
  const received: KeyboardEvent = { ...event, windowId };
  for (const entry of [...entries]) {
    if (entry.type !== type || (entry.windowIds && !(windowId && entry.windowIds.includes(windowId)))) continue;
    try { entry.listener(received); } catch (cause) { report(cause); }
  }
  if (type === "down" && event.consumed && !event.captured) dispatchKey(received);
}
/** Runs the command for a key. A web view takes its keys in another process, so its app passes them on with this. */
export function dispatchKey(event: KeyboardEvent) {
  for (const dispatch of [...dispatchers.listeners, ...dispatchers.commands, ...dispatchers.menus]) {
    try { if (dispatch(event)) return; } catch (cause) { report(cause); return; }
  }
}

let monitoring: Subscription | undefined;
let transition: Promise<unknown> = Promise.resolve();
function synchronize(): Promise<void> {
  const next = transition.then(async () => {
    const needed = entries.size > 0 || owners.size > 0;
    if (needed && !monitoring) {
      const subscription = onShellEvent("sparkWindowsKey", receive);
      try { await monitorKeyboard(true); } catch (error) { subscription.remove(); throw error; }
      monitoring = subscription;
    } else if (!needed && monitoring) {
      await monitorKeyboard(false);
      monitoring.remove();
      monitoring = undefined;
    }
  });
  transition = next.catch(() => {});
  return next;
}

export async function addKeyboardListener(type: "down" | "up", listener: KeyboardEventListener, options: { windowIds?: readonly string[] } = {}): Promise<AsyncRegistration> {
  if ((type !== "down" && type !== "up") || typeof listener !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected keyboard event type and listener");
  const entry: Entry = { type, listener, windowIds: options.windowIds && [...options.windowIds] };
  entries.add(entry);
  try { await synchronize(); } catch (error) { entries.delete(entry); throw error; }
  return { async remove() { if (entries.delete(entry)) await synchronize(); } };
}

export interface KeyClaim extends AsyncRegistration { update(rules: readonly KeyRule[]): Promise<void> }
let sequence = 0;
/** Takes keys away from the focused control. `capture` takes every key, to record a shortcut. */
export async function claimKeys(rules: readonly KeyRule[], { capture = false, dispatch, order = "commands" }: { capture?: boolean; dispatch?: Dispatcher; order?: Order } = {}): Promise<KeyClaim> {
  const id = `keys-${++sequence}`;
  let closed = false;
  const publish = (value: readonly KeyRule[]) => setKeyRules(id, value, capture);
  const close = async () => {
    closed = true;
    if (dispatch) dispatchers[order].delete(dispatch);
    await setKeyRules(id, [], false);
    owners.delete(id);
    await synchronize();
  };
  owners.add(id);
  if (dispatch) dispatchers[order].add(dispatch);
  try { await synchronize(); await publish(rules); } catch (error) { await close().catch(() => owners.delete(id)); throw error; }
  return {
    async update(value) {
      if (closed) throw new SparkError("E_CLOSED", "These keys were released");
      await publish(value);
    },
    async remove() { if (!closed) await close(); },
  };
}

export const getKeyboardAvailability = getShellAvailability;
