import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type * as Windows from "./public.windows";

export type { DialogButton, DialogProps, IconProps, PressProps, PressState, SliderProps, WindowsColors, WindowsTheme } from "./public.windows";

// Code shared between platforms may import these, but only Windows can use them.
const unsupported = (): never => { throw new SparkError("E_UNSUPPORTED_PLATFORM", "@legendapp/spark/ui/windows requires Windows"); };
export const Dialog: typeof Windows.Dialog = unsupported;
export const Icon: typeof Windows.Icon = unsupported;
export const Press: typeof Windows.Press = unsupported;
export const Slider: typeof Windows.Slider = unsupported;
export const Spinner: typeof Windows.Spinner = unsupported;
export const TabScope = unsupported as unknown as typeof Windows.TabScope;
export const getPressedModifiers: typeof Windows.getPressedModifiers = unsupported;
export const handlesKeys: typeof Windows.handlesKeys = unsupported;
export const holdKeys: typeof Windows.holdKeys = unsupported;
export const presentDialog: typeof Windows.presentDialog = async () => unsupported();
export const useWindowsColors: typeof Windows.useWindowsColors = unsupported;
export const useWindowsTheme: typeof Windows.useWindowsTheme = unsupported;
export { windowsRadius, windowsType } from "./core/theme";
