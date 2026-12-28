import { SparkError, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import type { WindowListenerOptions } from "./api";
import type { WindowsWindowEvent } from "./types";
export type { AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
export type { WindowListenerOptions } from "./api";
export type { MenuAction, WindowsTitleBarControl, WindowsToolbarItem, WindowsWindowEvent, WindowsWindowOptions } from "./types";
export interface FocusToolbarSearchOptions { value?: string }

// Code shared between platforms may import these, but only Windows has them.
const unsupported = (): never => { throw new SparkError("E_UNSUPPORTED_PLATFORM", "@legendapp/spark/windows/windows requires Windows"); };
/** Hears of the controls in a title bar that `windows` options drew, until the window closes. */
export async function addWindowsWindowListener(_id: string, _listener: (event: WindowsWindowEvent) => void, _options: WindowListenerOptions = {}): Promise<AsyncRegistration> { return unsupported(); }
export async function focusToolbarSearch(_id: string, _itemId: string, _options: FocusToolbarSearchOptions = {}): Promise<void> { unsupported(); }
/** Changes the text of a label or search field. */
export async function setToolbarItemText(_id: string, _itemId: string, _value: string): Promise<void> { unsupported(); }
