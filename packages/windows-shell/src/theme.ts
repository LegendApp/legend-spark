import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { Appearance } from "react-native";

import { platformColorNames, type SystemAppearance, type WindowsColors, windowsColors } from "./core/theme";
import { getSystemAppearance, getWindowAppearance, onShellEvent } from "./native/shell";

let current: SystemAppearance | undefined;
let windows = new Map<string, "light" | "dark" | undefined>();
const listeners = new Set<() => void>();
/** What Windows says, with the app's own `Appearance.setColorScheme` before the user's light or dark. */
function read() {
  if (current) return current;
  const system = getSystemAppearance();
  return current = system.highContrast ? system : { ...system, dark: Appearance.getColorScheme() === "dark" };
}
function changed() {
  current = undefined;
  windows = new Map();
  for (const listener of [...listeners]) listener();
}
// This one also comes when a window gets another `appearance`.
onShellEvent("sparkWindowsTheme", changed);
Appearance.addChangeListener(changed);
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function readWindow(windowId: string) {
  if (!windows.has(windowId)) windows.set(windowId, getWindowAppearance(windowId));
  return windows.get(windowId);
}
/** The appearance a window was given with its `appearance` option. */
export const useWindowAppearance = (windowId: string) => useSyncExternalStore(subscribe, () => readWindow(windowId));
export const WindowAppearanceContext = createContext<"light" | "dark" | undefined>(undefined);

/** The window a control is in, for the native menus it opens. */
export const WindowIdContext = createContext("main");
export const useShellWindowId = () => useContext(WindowIdContext);

export interface WindowsTheme { colors: WindowsColors; dark: boolean; highContrast: boolean; animations: boolean; transparency: boolean; textScale: number }
/** The user's Windows colors, which change while the app runs. A contrast theme wins over the window's own appearance. */
export function useWindowsTheme(): WindowsTheme {
  const system = useSyncExternalStore(subscribe, read);
  const override = useContext(WindowAppearanceContext);
  return useMemo(() => windowsTheme(override, system), [override, system]);
}
export function windowsTheme(appearance: "light" | "dark" | undefined, system = read()): WindowsTheme {
  const dark = appearance && !system.highContrast ? appearance === "dark" : system.dark;
  const { animations, highContrast, textScale, transparency } = system;
  return { colors: windowsColors({ ...system, dark }), dark, highContrast, animations, transparency: transparency && !highContrast, textScale };
}
export const useWindowsColors = () => useWindowsTheme().colors;

/** What `PlatformColor` gives in a window, by name. */
export const platformColors = (colors: WindowsColors) => Object.fromEntries(Object.entries(platformColorNames).map(([name, token]) => [name, colors[token]]));

/** For native surfaces that open over a window. */
export const isWindowDark = (windowId: string) => windowsTheme(readWindow(windowId)).dark;
