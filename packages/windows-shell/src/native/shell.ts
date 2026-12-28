import { SparkError, type Availability, type Subscription } from "@legendapp/spark-desktop-app/src/contracts";
import { NativeEventEmitter } from "react-native";

import { modifierBits } from "../core/modifiers";
import { defaultAppearance, type SystemAppearance } from "../core/theme";
import Native, { type Spec } from "./NativeSparkWindowsShell";

export interface Rect { x: number; y: number; width: number; height: number }
/** In window units. The insets are the space the system's caption buttons take. */
export interface WindowState { left: number; right: number; height: number; scale: number; title: string; maximized: boolean; fullscreen: boolean; active: boolean }
export interface TitleBarOptions {
  height: number;
  dark: boolean;
  backdrop: "none" | "mica";
  foreground: string; inactiveForeground: string; hover: string; pressed: string; hoverForeground: string;
  /** What `readWindowChrome` gives back after a reload. */
  chrome: string;
  /** Controls in the title bar. The rest of it drags the window. */
  passthrough: readonly Rect[];
}
export type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
export interface NativeMenuItem {
  key: string;
  type: "action" | "checkbox" | "radio" | "submenu" | "separator";
  label: string;
  enabled: boolean;
  checked?: boolean | "mixed";
  shortcut?: string;
  accessKey?: string;
  /** A Segoe Fluent Icons character. */
  icon?: string;
  items?: readonly NativeMenuItem[];
}
export interface MenuRequest {
  windowId: string;
  items: readonly NativeMenuItem[];
  x: number;
  y: number;
  dark: boolean;
  minWidth?: number;
  /** Opened from the menu bar, so Left and Right go to the menu beside it. */
  menuBar?: boolean;
  /** Opened with the keyboard, so the first item is selected and access keys show. */
  keyboard?: boolean;
}
export type MenuResult = { key: string } | { navigate: "left" | "right" } | { canceled: true };

export function getShellAvailability(): Availability {
  return Native ? { available: true } : { available: false, reason: "missing-module" };
}
function shell(): Spec {
  if (!Native) throw new SparkError("E_MODULE_UNAVAILABLE", "This build of the Windows host has no SparkWindowsShell module");
  return Native;
}

const missingFixes = Native?.getMissingFixes();
if (missingFixes) console.warn(missingFixes);

const emitter = Native && new NativeEventEmitter(Native);
interface ShellEvents {
  sparkWindowsTheme: unknown;
  sparkWindowsFrame: { windowId: string; state: string };
  sparkWindowsKey: unknown;
  /** Alt or F10 by itself has no letter. */
  sparkWindowsMenuKey: { windowId: string; letter: string };
}
export function onShellEvent<Name extends keyof ShellEvents>(name: Name, listener: (event: ShellEvents[Name]) => void): Subscription {
  return emitter?.addListener(name, listener) ?? { remove() {} };
}

export const getSystemAppearance = (): SystemAppearance => (Native ? JSON.parse(Native.getTheme()) : defaultAppearance);
/** What the window's `appearance` option says, or nothing for "system". */
export const getWindowAppearance = (windowId: string) => (Native?.getWindowAppearance(windowId) || undefined) as "light" | "dark" | undefined;
/** The title bar that JavaScript drew in this window before a reload, or that `desktop.config.json` asks for. Undefined for the system's. */
export function readWindowChrome(windowId: string): object | undefined {
  const chrome = Native?.getWindowChrome(windowId);
  return chrome ? JSON.parse(chrome) : undefined;
}
/** `windowId`, or the front window without it, if the user can see and use that. */
export const findUsableWindow = (windowId = "") => Native?.findUsableWindow(windowId) || undefined;
export function getPressedModifiers() {
  const pressed = Native?.getModifiers() ?? 0;
  const { alt, control, shift, win } = modifierBits;
  return { alt: (pressed & alt) !== 0, control: (pressed & control) !== 0, meta: (pressed & win) !== 0, shift: (pressed & shift) !== 0 };
}
export const getKeyCharacters = (code: string): readonly [plain: string, shifted: string] => (Native ? JSON.parse(Native.getKeyCharacters(code)) : ["", ""]);
export const getAppIcon = async (size: number): Promise<string> => shell().getAppIcon(size);
export const configureTitleBar = async (windowId: string, options: TitleBarOptions): Promise<WindowState> => JSON.parse(await shell().configureTitleBar(windowId, JSON.stringify(options)));
export const edit = async (command: EditCommand): Promise<void> => shell().edit(command);
export const monitorKeyboard = async (enabled: boolean): Promise<void> => shell().monitorKeyboard(enabled);
export const setKeyRules = async (ownerId: string, rules: readonly object[], capture: boolean): Promise<void> => shell().setKeyRules(ownerId, JSON.stringify(rules), capture);
export const setKeyFocus = (windowId: string, focus: string): void => Native?.setKeyFocus(windowId, focus);
export const setAccessKeys = async (windowId: string, letters: string): Promise<void> => shell().setAccessKeys(windowId, letters);
/** A press gives its control the keyboard only after the current turn, and that would close a menu that is already open. */
export async function showMenu(request: MenuRequest): Promise<MenuResult> {
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  return JSON.parse(await shell().showMenu(JSON.stringify(request)));
}
