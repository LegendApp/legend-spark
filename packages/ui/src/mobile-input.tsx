import { useCallback, useRef } from "react";
import { TextInput as RNTextInput } from "react-native";
import { useControl, useTextInputRef, useTextValue } from "./control";
import type { ControlRef, TextInputProps } from "./types";
const bezel = { borderWidth: 1, borderColor: "#8e8e93", borderRadius: 6, paddingHorizontal: 8 };
/** RN owns text editing, IME, controlled-value reconciliation and selection on mobile. */
export function TextInput(props: TextInputProps) {
  const layout = useRef<ControlRef>(null), input = useRef<RNTextInput>(null);
  const control = useControl({ ...props, ref: layout }), state = useTextValue(props);
  const ref = useCallback((view: RNTextInput | null) => { input.current = view; control.ref(view); }, [control.ref]);
  useTextInputRef(props.ref, layout, input, (view, command) => view[command]());
  const { multiline = false, variant = "default", onFocus, onBlur } = props;
  const onSubmit = multiline ? undefined : props.onSubmitEditing;
  return <RNTextInput ref={ref} value={state.controlled ? state.text : undefined} defaultValue={state.defaultText}
    onChangeText={text => { if (control.active()) props.onChangeText?.(text); }} editable={!control.disabled} multiline={multiline} placeholder={props.placeholder}
    returnKeyType={variant === "search" ? "search" : undefined} maxLength={props.maxLength} autoFocus={props.autoFocus}
    onFocus={onFocus && (() => { if (control.active()) onFocus(); })}
    onBlur={onBlur && (() => { if (control.mounted()) onBlur(); })}
    onSubmitEditing={onSubmit && (() => { if (control.active()) onSubmit(); })} submitBehavior={onSubmit ? "submit" : undefined}
    accessibilityLabel={props.accessibilityLabel} accessibilityState={{ disabled: control.disabled }} testID={props.testID}
    style={[{ width: 240, height: multiline ? 88 : 44, textAlignVertical: multiline ? "top" : "center" }, variant !== "borderless" && bezel, props.style]} />;
}
