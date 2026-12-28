import { SparkError, asyncRegistration, nativeError, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { chromeOf } from "@legendapp/spark-windows-shell";
import type { WindowListenerOptions } from "./api";
import type { FocusToolbarSearchOptions } from "./frame";
import { isInfo, subscribeToWindowInstance, windowCall } from "./transport";
import type { WindowsWindowEvent } from "./types";
import { keys, object, text, windowId } from "./validation";
export type * from "./frame";

export async function addWindowsWindowListener(id: string, listener: (event: WindowsWindowEvent) => void, options: WindowListenerOptions = {}): Promise<AsyncRegistration> {
  windowId(id); object(options, "listener options"); keys(options, ["onError"]);
  const { onError = console.error } = options;
  if (typeof listener !== "function" || typeof onError !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected window event callbacks");
  const stop = chromeOf(id).onEvent(event => { try { listener(event); } catch (cause) { onError(nativeError(cause)); } });
  try {
    const lifetime = await subscribeToWindowInstance(id, stop, ["closed"]);
    return asyncRegistration(stop, () => lifetime.remove());
  } catch (cause) { stop(); throw cause; }
}
async function withWindow(id: string, action: () => void) { await windowCall("info", { id }, isInfo); action(); }
export async function focusToolbarSearch(id: string, itemId: string, options: FocusToolbarSearchOptions = {}): Promise<void> {
  windowId(id); text(itemId, "toolbar item ID", false); object(options, "search options"); keys(options, ["value"]);
  if (options.value !== undefined) text(options.value, "search value");
  await withWindow(id, () => chromeOf(id).focusSearch(itemId, options.value));
}
export async function setToolbarItemText(id: string, itemId: string, value: string): Promise<void> {
  windowId(id); text(itemId, "toolbar item ID", false); text(value, "toolbar text");
  await withWindow(id, () => chromeOf(id).setItemText(itemId, value));
}
