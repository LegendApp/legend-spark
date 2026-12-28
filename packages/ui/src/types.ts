import type { Ref, RefObject } from "react";
import type { StyleProp, TextStyle, ViewStyle } from "react-native";
import type { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
/** A layout-only ref; backend objects and native control methods stay internal. */
export interface ControlRef { measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void }
export interface ControlProps {
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<ControlRef>;
  onError?: (error: SparkError) => void;
}
/**
 * A native text button. Without a width or height style it takes its intrinsic size on desktop.
 * `disclosure` is the disclosure button of macOS and Windows (a chevron); it requires `expanded`, and its text names it for accessibility.
 */
export interface ButtonProps extends ControlProps {
  children: string;
  onPress?: () => void;
  variant?: "default" | "bordered" | "borderless" | "disclosure";
  /** Controlled expansion of a `disclosure` button; toggle it in `onPress`. Only valid with that variant. */
  expanded?: boolean;
  /** SF Symbol shown before the title on macOS (not with `disclosure`), or the icon that means the same on Windows. A name missing on this system reports `E_NOT_FOUND`; other platforms report `E_UNSUPPORTED_PLATFORM`. */
  symbol?: string;
  /** Control size; `regular` (default) everywhere, `small` and `mini` on macOS, Windows and web. */
  size?: "regular" | "small" | "mini";
}
/** A controlled on/off switch. */
export interface SwitchProps extends ControlProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityHint?: string;
}
/** A controlled native checkbox. `children` is its label; without one, set `accessibilityLabel`. */
export interface CheckboxProps extends ControlProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  children?: string;
}
/** A TextInput's layout ref, plus focus and blur of the mounted input. */
export interface TextInputRef extends ControlRef { focus(): void; blur(): void }
interface TextInputCommonProps extends Omit<ControlProps, "ref" | "style"> {
  // A ref object typed `ControlRef`, as before 0.0.8, still receives the handle.
  ref?: Ref<TextInputRef> | RefObject<ControlRef | null>;
  /** View styles plus text `color` and `fontSize`. Padding insets the text. */
  style?: StyleProp<ViewStyle & Pick<TextStyle, "color" | "fontSize">>;
  /** `borderless` drops the native bezel and background, so a `style` border is the only border. `search` is a single-line search field. */
  variant?: "default" | "borderless" | "search";
  /** Shown while the input is empty. */
  placeholder?: string;
  /** Several lines that wrap and scroll (an NSTextView on macOS, a `textarea` on web); Return inserts a newline. Defaults to one line. */
  multiline?: boolean;
  /** The most UTF-16 code units the user can enter, as in React Native; longer typing or pasting keeps the part that fits. */
  maxLength?: number;
  /** Focuses the input when it mounts. */
  autoFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Handles single-line Return without blurring. Multiline Return keeps inserting newlines. */
  onSubmitEditing?: () => void;
  /** AppKit options. Other platforms reject this option. */
  macos?: {
    /** Set false to hide AppKit's focus ring on the single-line field. Defaults to true. */
    showFocusRing?: boolean;
  };
}
export interface ControlledTextInputProps extends TextInputCommonProps {
  value: string;
  defaultValue?: never;
  onChangeText?: (text: string) => void;
}
export interface UncontrolledTextInputProps extends TextInputCommonProps {
  value?: never;
  /** Read only on mount. Remount to reset an uncontrolled input. */
  defaultValue?: string;
  onChangeText?: (text: string) => void;
}
export type TextInputProps = ControlledTextInputProps | UncontrolledTextInputProps;
export interface SelectOption { label: string; value: string }
interface ChoiceControlProps extends ControlProps {
  options: readonly SelectOption[];
  value: string;
  onValueChange: (value: string) => void;
}
export interface SelectProps extends ChoiceControlProps {
  accessibilityHint?: string;
  /** Borderless popup on macOS, Windows and web. Other platforms report `E_UNSUPPORTED_PLATFORM`. */
  variant?: "default" | "borderless";
}
export interface SegmentedControlProps extends ChoiceControlProps {
  accessibilityHint?: string;
  /** `small` is the compact control size. Defaults to `regular`. */
  size?: "regular" | "small";
  /** `fit` sizes segments to their labels; `fill` shares the control's width equally. Defaults to `fit`. */
  distribution?: "fit" | "fill";
}
/** A controlled group of native radio buttons: one per option, with `value` selected. */
export interface RadioGroupProps extends ChoiceControlProps {
  /** `vertical` (default) stacks the buttons; `horizontal` puts them on one line. */
  orientation?: "vertical" | "horizontal";
  /** AppKit control size: `regular` (default), `small` or `mini`. Windows has one size. */
  size?: "regular" | "small" | "mini";
}
export type ControlKind = "button" | "text-input" | "select" | "segmented-control" | "checkbox" | "radio-group" | "switch";
