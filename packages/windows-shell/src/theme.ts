import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

import { platformColorNames, type SystemAppearance, type WindowsColors, windowsColors } from "./core/theme";
import { getSystemAppearance, onShellEvent } from "./native/shell";

let current: SystemAppearance | undefined;
const listeners = new Set<() => void>();
const read = () => (current ??= getSystemAppearance());
onShellEvent("sparkWindowsTheme", () => {
  current = getSystemAppearance();
  for (const listener of listeners) listener();
});
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The appearance a window asked for with its `appearance` option. */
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
