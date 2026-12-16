import { useCallback, useRef, useState, type ElementRef } from "react";
import { Platform, StyleSheet, Text, View, type NativeSyntheticEvent, type ViewStyle } from "react-native";
import NativeTextInput, { Commands as TextInputCommands } from "./SparkTextInputNativeComponent";
import NativeButton from "./SparkButtonNativeComponent";
import NativeSelect from "./native-select/NativeSelectNativeComponent";
import WindowsSelect from "./SparkSelectNativeComponent";
import NativeSegmentedControl from "./native-select/NativeSegmentedControlNativeComponent";
import NativeRadioGroup from "./radio-group/RadioGroupNativeComponent";
import { RadioGroupFallback } from "./checkbox-unavailable";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { macosButton, unsupportedPlatform, useControl, useTextInputRef, useTextValue, validateButton, validateCheckbox, validateRadioGroup, validateSegmented } from "./control";
import { getControlAvailability } from "./availability";
import { selectionIndex, validateSelectVariant } from "./select";
import type { ButtonProps, CheckboxProps, ControlRef, RadioGroupProps, TextInputProps, SelectProps, SegmentedControlProps } from "./types";
export { Switch } from "./switch";
export type { SwitchProps, ButtonProps, CheckboxProps, RadioGroupProps, TextInputProps, ControlledTextInputProps, UncontrolledTextInputProps, TextInputRef, SelectProps, SelectOption, SegmentedControlProps, ControlProps, ControlRef, ControlKind } from "./types";
export { getControlAvailability } from "./availability";

// AppKit controls can report their intrinsic size. Explicit styles take precedence.
function useIntrinsicSize(control: ReturnType<typeof useControl>) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  function measured(event: NativeSyntheticEvent<{ width: number; height: number }>) {
    if (!control.mounted()) return;
    const { width, height } = event?.nativeEvent ?? {};
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) { control.error(new SparkError("E_INVALID_DATA", "Invalid native control size")); return; }
    setSize(previous => previous?.width === width && previous.height === height ? previous : { width, height });
  }
  return { frame: Platform.OS === "windows" ? { width: 160, height: 36 } : size, measured };
}
export function Button(props: ButtonProps) {
  validateButton(props);
  const { children, variant = "default", expanded, symbol, size = "regular", onPress, accessibilityLabel = children, style, testID } = props;
  const disclosure = variant === "disclosure";
  const control = useControl(props, Platform.OS === "windows" && macosButton(props) ? unsupportedPlatform : getControlAvailability("button"));
  function symbolError(event: NativeSyntheticEvent<{ name: string; message: string }>) {
    if (!control.mounted()) return;
    if (typeof event?.nativeEvent?.name !== "string" || typeof event?.nativeEvent?.message !== "string") { control.error(new SparkError("E_INVALID_DATA", "Invalid symbol error")); return; }
    if (event.nativeEvent.name === symbol) control.error(new SparkError("E_NOT_FOUND", event.nativeEvent.message));
  }
  const intrinsic = useIntrinsicSize(control);
  const [revision, revise] = useState(0);
  if (control.failed) return <View ref={control.ref} style={[{ width: 160, height: 36 }, style]} testID={testID} accessible accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: true, expanded }}><Text>{children}</Text></View>;
  return <NativeButton ref={control.ref} title={children} disabled={control.disabled} variant={variant} checked={expanded ?? false} checkedRevision={revision} accessibilityLabel={accessibilityLabel} symbol={symbol ?? ""} controlSize={size} onSymbolError={symbolError}
    onButtonPress={() => { if (!control.active()) return; if (disclosure) revise(value => value + 1); onPress?.(); }} onIntrinsicSize={intrinsic.measured} onUnavailable={control.unavailable} testID={testID} style={[intrinsic.frame, style]} />;
}
export function Checkbox(props: CheckboxProps) {
  validateCheckbox(props);
  const control = useControl(props, getControlAvailability("checkbox"));
  const intrinsic = useIntrinsicSize(control);
  const [revision, revise] = useState(0);
  const { children = "", value, onValueChange, accessibilityLabel = children, style, testID } = props;
  if (control.failed) return <View ref={control.ref} style={style} testID={testID} accessible accessibilityRole="checkbox" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value, disabled: true }}><Text>{children}</Text></View>;
  return <NativeButton ref={control.ref} title={children} disabled={control.disabled} variant="checkbox" checked={value} checkedRevision={revision} accessibilityLabel={accessibilityLabel}
    onButtonPress={() => { if (!control.active()) return; revise(count => count + 1); onValueChange(!value); }} onIntrinsicSize={intrinsic.measured} onUnavailable={control.unavailable} testID={testID} style={[intrinsic.frame, style]} />;
}
// React Native Windows gives the WinUI TextBox no padding, its text color is not wired up, and its MaxLength 0 means unlimited.
function windowsUnsupported(props: TextInputProps) {
  const style = StyleSheet.flatten(props.style) ?? {};
  return props.maxLength === 0 || style.color !== undefined || Object.keys(style).some(key => key.startsWith("padding"));
}
export function TextInput(props: TextInputProps) {
  const layout = useRef<ControlRef>(null), native = useRef<ElementRef<typeof NativeTextInput>>(null);
  const control = useControl({ ...props, ref: layout }, Platform.OS === "windows" && windowsUnsupported(props) ? unsupportedPlatform : getControlAvailability("text-input"));
  const value = useTextValue(props);
  const nativeRef = useCallback((view: ElementRef<typeof NativeTextInput> | null) => {
    native.current = view;
    control.ref(view);
  }, [control.ref]);
  useTextInputRef(props.ref, layout, native, (view, command) => {
    if (Platform.OS === "windows" && command === "blur") throw new SparkError("E_UNSUPPORTED_PLATFORM", "WinUI cannot blur a text input");
    TextInputCommands[command](view);
  });
  function changed(event: NativeSyntheticEvent<{ text: string; eventCount: number }>) {
    if (!control.active()) return;
    const data = event?.nativeEvent;
    if (typeof data?.text !== "string" || !Number.isSafeInteger(data.eventCount) || data.eventCount < 1 || data.eventCount > 2147483647) { control.error(new SparkError("E_INVALID_DATA", "Invalid native text change")); return; }
    if (value.acknowledge(data.eventCount)) props.onChangeText?.(data.text);
  }
  const { accessibilityLabel, testID, placeholder, multiline = false, variant, maxLength, autoFocus, onFocus, onBlur, macos } = props;
  // Text color and font size reach the native view from the flattened style.
  const style = [{ width: 240, height: multiline ? 80 : 36 }, props.style] as ViewStyle[];
  if (control.failed) return <View ref={control.ref} style={style} testID={testID} accessible accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: true }}><Text>{value.controlled ? value.text : value.defaultText}</Text></View>;
  const onSubmit = multiline ? undefined : props.onSubmitEditing;
  return <NativeTextInput ref={nativeRef} text={value.text} defaultText={value.defaultText} controlled={value.controlled} eventCount={value.eventCount}
    disabled={control.disabled} placeholder={placeholder} multiline={multiline} variant={variant === "search" && Platform.OS === "windows" ? "default" : variant} maxLength={maxLength} autoFocus={autoFocus} onTextChange={changed} onUnavailable={control.unavailable}
    handlesSubmit={onSubmit ? true : undefined} showFocusRing={macos?.showFocusRing}
    onInputFocus={onFocus && (() => { if (control.active()) onFocus(); })}
    onInputBlur={onBlur && (() => { if (control.mounted()) onBlur(); })}
    onSparkTextInputSubmit={onSubmit && (() => { if (control.active()) onSubmit(); })}
    accessibilityLabel={accessibilityLabel} testID={testID} style={style} />;
}
function Selection({ segmented, size = "regular", distribution = "fit", ...props }: SelectProps & Pick<SegmentedControlProps, "size" | "distribution"> & { segmented: boolean }) {
  selectionIndex(props.options, props.value);
  if (typeof props.onValueChange !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected onValueChange");
  const { variant = "default" } = props;
  const control = useControl(props, variant === "borderless" && Platform.OS !== "macos" ? unsupportedPlatform : getControlAvailability(segmented ? "segmented-control" : "select"));
  const intrinsic = useIntrinsicSize(control);
  const fit = segmented && Platform.OS === "macos" && distribution === "fit";
  const [selectionRevision, revise] = useState(0);
  const { options, value, onValueChange, accessibilityLabel, accessibilityHint, style, testID } = props;
  function changed(event: NativeSyntheticEvent<{ value: string }>) {
    if (!control.active()) return;
    const next = event?.nativeEvent?.value;
    if (!options.some(option => option.value === next)) { control.error(new SparkError("E_INVALID_DATA", "Native selection is not an option")); return; }
    revise(revision => revision + 1); onValueChange(next);
  }
  const common = { ref: control.ref, value, accessibilityLabel, accessibilityHint, testID, style: [fit && intrinsic.frame ? intrinsic.frame : { width: 240, height: 36 }, style], selectionRevision };
  if (control.failed) return <View ref={control.ref} style={common.style} testID={testID} accessible accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} accessibilityState={{ disabled: true }}><Text>{options.find(option => option.value === value)!.label}</Text></View>;
  if (segmented) return <NativeSegmentedControl {...common} segmentsJson={JSON.stringify(options)} enabled={!control.disabled} controlSize={size} distribution={distribution} onIntrinsicSize={fit ? intrinsic.measured : undefined} onValueChange={changed} />;
  if (Platform.OS === "windows") return <WindowsSelect {...common} itemsJson={JSON.stringify(options)} disabled={control.disabled} onSelectionChange={changed} onUnavailable={control.unavailable} />;
  return <NativeSelect {...common} borderless={variant === "borderless"} itemsJson={JSON.stringify(options)} enabled={!control.disabled} onValueChange={changed} />;
}
export function Select(props: SelectProps) { validateSelectVariant(props.variant); return <Selection {...props} segmented={false} />; }
export function SegmentedControl(props: SegmentedControlProps) { validateSegmented(props); return <Selection {...props} segmented />; }
/** AppKit radio buttons (NSButton) in a stack. Without a width or height style it takes its intrinsic size. */
export function RadioGroup(props: RadioGroupProps) {
  validateRadioGroup(props);
  const control = useControl(props, getControlAvailability("radio-group"));
  const intrinsic = useIntrinsicSize(control);
  const [selectionRevision, revise] = useState(0);
  const { options, value, onValueChange, orientation = "vertical", size = "regular", accessibilityLabel, style, testID } = props;
  function changed(event: NativeSyntheticEvent<{ value: string }>) {
    if (!control.active()) return;
    const next = event?.nativeEvent?.value;
    if (!options.some(option => option.value === next)) { control.error(new SparkError("E_INVALID_DATA", "Native selection is not an option")); return; }
    revise(revision => revision + 1); onValueChange(next);
  }
  if (control.failed) return <RadioGroupFallback {...props} controlRef={control.ref} />;
  return <NativeRadioGroup ref={control.ref} itemsJson={JSON.stringify(options.map(({ label, value }) => ({ label, value })))} value={value} selectionRevision={selectionRevision} enabled={!control.disabled} orientation={orientation} controlSize={size}
    accessibilityLabel={accessibilityLabel} testID={testID} onValueChange={changed} onIntrinsicSize={intrinsic.measured} style={[intrinsic.frame, style]} />;
}
