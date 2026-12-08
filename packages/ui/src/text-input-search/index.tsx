import { createElement, useCallback, useRef, type ElementRef, type Ref } from "react";
import { Text, View, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { useControl, useTextInputRef, useTextValue } from "../control";
import { macosViewAvailability, appearance } from "../specialized";
import type { ControlRef, ControlledTextInputProps, TextInputRef, UncontrolledTextInputProps } from "../types";
import NativeSearch, { Commands } from "./TextInputSearchNativeComponent";
type TextInputOnly = "ref" | "style" | "variant" | "maxLength" | "autoFocus" | "onFocus" | "onBlur" | "onSubmitEditing" | "macos";
export type TextInputSearchProps = (Omit<ControlledTextInputProps, TextInputOnly> | Omit<UncontrolledTextInputProps, TextInputOnly>) & {
  style?: StyleProp<ViewStyle>;
  appearance?: "dark" | "light" | "system";
  placeholder?: string;
  ref?: Ref<TextInputSearchRef>;
};
export interface TextInputSearchRef extends TextInputRef {}
export function getSearchAvailability() { return macosViewAvailability("TextInputSearch"); }
export function TextInputSearch({ ref, appearance: theme = "system", placeholder = "", ...props }: TextInputSearchProps) {
  appearance(theme);
  if (typeof placeholder !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected search placeholder");
  if ((props as { macos?: unknown }).macos !== undefined) throw new SparkError("E_UNSUPPORTED_OPTION", "TextInputSearch has no macos options; use its ref to focus");
  const layout = useRef<ControlRef>(null), native = useRef<ElementRef<typeof NativeSearch>>(null);
  const control = useControl({ ...props, ref: layout }, getSearchAvailability()), value = useTextValue(props);
  const nativeRef = useCallback((view: ElementRef<typeof NativeSearch> | null) => { native.current = view; control.ref(view); }, [control.ref]);
  useTextInputRef(ref, layout, native, (view, command) => Commands[command](view));
  function changed(event: NativeSyntheticEvent<{ text: string; eventCount: number }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    if (typeof data?.text !== "string" || !Number.isSafeInteger(data.eventCount) || data.eventCount < 1 || data.eventCount > 2147483647) { control.error(new SparkError("E_INVALID_DATA", "Invalid search input event")); return; }
    if (value.acknowledge(data.eventCount)) props.onChangeText?.(data.text);
  }
  if (control.failed) return <View ref={control.ref} style={props.style} testID={props.testID} accessible accessibilityLabel={props.accessibilityLabel} accessibilityState={{ disabled: true }}><Text>{value.controlled ? value.text : value.defaultText}</Text></View>;
  return createElement(NativeSearch, { ref: nativeRef, appearance: theme, placeholder, disabled: control.disabled, controlled: value.controlled, eventCount: value.eventCount, defaultText: value.defaultText, text: value.text, onChangeText: changed, style: props.style, testID: props.testID, accessibilityLabel: props.accessibilityLabel });
}
