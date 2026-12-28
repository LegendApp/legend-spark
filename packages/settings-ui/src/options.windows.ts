import type { NavigatorWindowOptions } from "@legendapp/spark-desktop-windows/src/windows/types";
import type { CreateSettingsWindowOptionsInput } from "./options";
export type * from "./options";

/** A window with Mica whose title bar only has the title. */
export function createSettingsWindowOptions({ macos: _, ...options }: CreateSettingsWindowOptionsInput = {}): NavigatorWindowOptions {
  return {
    title: "Settings", size: { width: 820, height: 640 }, minSize: { width: 720, height: 500 },
    ...options, show: false,
    windows: { menuBar: false, ...options.windows },
  };
}
