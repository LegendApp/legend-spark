import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from "react";
import { Platform } from "react-native";
import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { selectionIndex } from "./select";
import type { ButtonProps, CheckboxProps, ControlProps, ControlRef, RadioGroupProps, SegmentedControlProps, TextInputProps, TextInputRef } from "./types";
export type MeasureTarget = ControlRef | null;
export function useControl(props: ControlProps, availability: Availability = { available: true }) {
  const { disabled = false, onError = console.error } = props;
  if (typeof disabled !== "boolean" || typeof onError !== "function" || (props.accessibilityLabel !== undefined && typeof props.accessibilityLabel !== "string") || (props.testID !== undefined && typeof props.testID !== "string")) throw new SparkError("E_INVALID_ARGUMENT", "Invalid control options");
  const target = useRef<MeasureTarget>(null), mounted = useRef(false), reported = useRef<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const reason = availability.available ? undefined : availability.reason;
  useEffect(() => {
    if (reason && reported.current !== reason) {
      reported.current = reason;
      onError(new SparkError(reason === "unsupported-platform" ? "E_UNSUPPORTED_PLATFORM" : reason === "missing-module" ? "E_MODULE_UNAVAILABLE" : "E_UNAVAILABLE", "Native control is unavailable"));
    }
  }, [reason, onError]);
  useImperativeHandle(props.ref, () => ({ measureInWindow(callback) {
    if (typeof callback !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected a measurement callback");
    if (!target.current || !mounted.current) throw new SparkError("E_CLOSED", "Control is not mounted");
    target.current.measureInWindow((...bounds) => { if (mounted.current) callback(...bounds); });
  } }), []);
  function error(error: SparkError) { if (mounted.current) onError(error); }
  function unavailable(event: { nativeEvent: { message: string } }) {
    if (!mounted.current) return;
    if (typeof event?.nativeEvent?.message !== "string") { error(new SparkError("E_INVALID_DATA", "Invalid native control error")); return; }
    setFailed(true); error(new SparkError("E_UNAVAILABLE", event.nativeEvent.message));
  }
  const ref = useCallback((value: MeasureTarget) => { target.current = value; }, []);
  return { ref, disabled, failed: failed || !availability.available, error, unavailable, mounted: () => mounted.current, active: () => mounted.current && !disabled && !failed && availability.available };
}
export const controlKinds = ["button", "text-input", "select", "segmented-control", "checkbox", "radio-group", "switch"] as const;
export const unsupportedPlatform: Availability = { available: false, reason: "unsupported-platform" };
export function validateButton(props: ButtonProps) {
  if (typeof props.children !== "string" || !props.children.length || (props.onPress !== undefined && typeof props.onPress !== "function") || (props.variant !== undefined && !["default", "bordered", "borderless", "disclosure"].includes(props.variant))) throw new SparkError("E_INVALID_ARGUMENT", "Invalid button options");
  if ((props.variant === "disclosure") !== (props.expanded !== undefined) || (props.expanded !== undefined && typeof props.expanded !== "boolean")) throw new SparkError("E_INVALID_ARGUMENT", "Disclosure buttons require a boolean expanded; other buttons do not take it");
  if (props.symbol !== undefined && (typeof props.symbol !== "string" || !props.symbol.length || props.symbol.includes("\0") || props.variant === "disclosure")) throw new SparkError("E_INVALID_ARGUMENT", "A button symbol is a nonempty SF Symbol name, and disclosure buttons take none");
  if (props.size !== undefined && !["regular", "small", "mini"].includes(props.size)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid button size");
}
/** Button options only AppKit (and, for `size`, the web) can honor. */
export function macosButton(props: ButtonProps) {
  return props.variant === "disclosure" || props.symbol !== undefined || (props.size !== undefined && props.size !== "regular");
}
export function validateCheckbox(props: CheckboxProps) {
  if (typeof props.value !== "boolean" || typeof props.onValueChange !== "function" || (props.children !== undefined && (typeof props.children !== "string" || !props.children.length))) throw new SparkError("E_INVALID_ARGUMENT", "Invalid checkbox options");
  if (props.children === undefined && !props.accessibilityLabel) throw new SparkError("E_INVALID_ARGUMENT", "A checkbox without a label requires accessibilityLabel");
}
export function validateSegmented(props: SegmentedControlProps) {
  if ((props.size !== undefined && !["regular", "small"].includes(props.size)) || (props.distribution !== undefined && !["fit", "fill"].includes(props.distribution))) throw new SparkError("E_INVALID_ARGUMENT", "Invalid segmented control options");
}
export function validateRadioGroup(props: RadioGroupProps) {
  selectionIndex(props.options, props.value);
  if (typeof props.onValueChange !== "function" || (props.orientation !== undefined && !["vertical", "horizontal"].includes(props.orientation)) || (props.size !== undefined && !["regular", "small", "mini"].includes(props.size))) throw new SparkError("E_INVALID_ARGUMENT", "Invalid radio group options");
}
export function useTextValue(props: TextInputProps) {
  const { macos, variant, maxLength, autoFocus } = props;
  if (variant === "search" && props.multiline) throw new SparkError("E_INVALID_ARGUMENT", "Search fields must be single-line");
  if (macos !== undefined) {
    if (Platform.OS !== "macos") throw new SparkError("E_UNSUPPORTED_OPTION", "TextInput macos options require macOS");
    if (!macos || typeof macos !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Invalid TextInput macos options");
    for (const key of Object.keys(macos)) if (key !== "showFocusRing") throw new SparkError("E_UNSUPPORTED_OPTION", `Unknown TextInput macos option: ${key}`);
    if (macos.showFocusRing !== undefined && typeof macos.showFocusRing !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "Invalid TextInput macos options");
  }
  if ((variant !== undefined && variant !== "default" && variant !== "borderless" && variant !== "search") || (maxLength !== undefined && (!Number.isInteger(maxLength) || maxLength < 0 || maxLength > 2147483647)) ||
    (autoFocus !== undefined && typeof autoFocus !== "boolean") || [props.onFocus, props.onBlur, props.onSubmitEditing].some(callback => callback !== undefined && typeof callback !== "function")) {
    throw new SparkError("E_INVALID_ARGUMENT", "Invalid TextInput options");
  }
  const controlled = props.value !== undefined;
  const initialMode = useRef(controlled), initialText = useRef(props.defaultValue ?? ""), latestCount = useRef(0);
  if (initialMode.current !== controlled) throw new SparkError("E_INVALID_ARGUMENT", "TextInput cannot switch controlled mode; remount it instead");
  if ((controlled && (typeof props.value !== "string" || props.defaultValue !== undefined)) || (props.defaultValue !== undefined && typeof props.defaultValue !== "string") || (props.onChangeText !== undefined && typeof props.onChangeText !== "function")) throw new SparkError("E_INVALID_ARGUMENT", "TextInput requires a string value or defaultValue, not both");
  const [eventCount, setEventCount] = useState(0);
  return { controlled, text: props.value ?? "", defaultText: initialText.current, eventCount, acknowledge(count: number) { if (count <= latestCount.current) return false; latestCount.current = count; if (controlled) setEventCount(count); return true; } };
}
/** A text input ref: the control's layout plus focus and blur of the mounted input. */
export function useTextInputRef<T>(ref: Ref<TextInputRef> | RefObject<ControlRef | null> | undefined, layout: RefObject<ControlRef | null>, input: RefObject<T | null>, run: (input: T, command: "focus" | "blur") => void) {
  useImperativeHandle(ref as Ref<TextInputRef> | undefined, () => {
    function command(name: "focus" | "blur") { if (!input.current) throw new SparkError("E_CLOSED", "Text input is not mounted or available"); run(input.current, name); }
    return {
      measureInWindow(callback) { if (!layout.current) throw new SparkError("E_CLOSED", "Text input is not mounted"); layout.current.measureInWindow(callback); },
      focus() { command("focus"); },
      blur() { command("blur"); },
    };
  }, []);
}
