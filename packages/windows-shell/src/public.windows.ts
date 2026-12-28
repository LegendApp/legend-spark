/** `@legendapp/spark/ui/windows`: what Windows apps build their own controls from. */
export { handlesKeys, Slider, type SliderProps } from "./controls/controls";
export { Icon, type IconProps } from "./controls/Icon";
export { Press, type PressProps, type PressState } from "./controls/Press";
export { Spinner } from "./controls/Spinner";
export { holdKeys } from "./core/keyFocus";
export { windowsRadius, windowsType, type WindowsColors } from "./core/theme";
export { Dialog, type DialogButton, type DialogProps, presentDialog } from "./Dialog";
export { getPressedModifiers } from "./native/shell";
export { default as TabScope } from "./native/SparkTabScopeNativeComponent";
export { useWindowsColors, useWindowsTheme, type WindowsTheme } from "./theme";
