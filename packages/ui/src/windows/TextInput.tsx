import { TextBox } from "@legendapp/spark-windows-shell";
import { useCallback, useRef, useState } from "react";
import type { TextInput as NativeTextInput } from "react-native";

import { useControl, useTextInputRef, useTextValue } from "../control";
import type { ControlRef, TextInputProps } from "../types";

export function TextInput(props: TextInputProps) {
  const layout = useRef<ControlRef>(null), native = useRef<NativeTextInput>(null);
  const control = useControl({ ...props, ref: layout });
  const { controlled, defaultText, text } = useTextValue(props);
  const [own, setOwn] = useState(defaultText);
  const shown = controlled ? text : own;
  const nativeRef = useCallback((view: NativeTextInput | null) => { native.current = view; control.ref(view); }, [control.ref]);
  useTextInputRef(props.ref, layout, native, (view, command) => view[command]());
  const { accessibilityLabel, autoFocus, maxLength, multiline = false, onBlur, onChangeText, onFocus, placeholder, style, testID, variant } = props;
  const onSubmit = multiline ? undefined : props.onSubmitEditing;
  return (
    <TextBox
      accessibilityLabel={accessibilityLabel}
      autoFocus={autoFocus}
      disabled={control.disabled}
      maxLength={maxLength}
      multiline={multiline}
      onBlur={() => { if (control.mounted()) onBlur?.(); }}
      onChangeText={(next) => {
        // The native field takes a `maxLength` of 0 for no limit.
        if (!control.active() || (maxLength === 0 && next.length >= shown.length)) return;
        if (!controlled) setOwn(next);
        onChangeText?.(next);
      }}
      onFocus={() => { if (control.active()) onFocus?.(); }}
      onSubmitEditing={onSubmit && (() => { if (control.active()) onSubmit(); })}
      placeholder={placeholder}
      ref={nativeRef}
      style={style}
      submitBehavior={multiline ? "newline" : "submit"}
      testID={testID}
      value={shown}
      variant={variant}
    />
  );
}
