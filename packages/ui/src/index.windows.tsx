import { nativeError, SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import * as Fluent from "@legendapp/spark-windows-shell";

import { controlKinds, useControl, validateButton, validateCheckbox, validateRadioGroup, validateSegmented } from "./control";
import { selectionIndex, validateSelectVariant } from "./select";
import type { ButtonProps, CheckboxProps, ControlKind, RadioGroupProps, SegmentedControlProps, SelectProps, SwitchProps } from "./types";
import { useIconError } from "./windows/useIconError";

export type * from "./index";
export { TextInput } from "./windows/TextInput";

/** Spark draws all of them itself, as WinUI's look. */
export function getControlAvailability(control: ControlKind): Availability {
  if (!controlKinds.includes(control)) throw new SparkError("E_INVALID_ARGUMENT", "Unknown control kind");
  return { available: true };
}

export function Button(props: ButtonProps) {
  validateButton(props);
  const { children, expanded, onPress, size, style, symbol, testID, variant = "default", accessibilityLabel = children } = props;
  const control = useControl(props);
  useIconError(symbol, control.error);
  const shared = { accessibilityLabel, disabled: control.disabled, onPress: () => { if (control.active()) onPress?.(); }, ref: control.ref, size, style, testID };
  return (
    <Fluent.OwnSize style={style}>
      {variant === "disclosure"
        ? <Fluent.Button {...shared} expanded={expanded} icon={expanded ? "chevron.up" : "chevron.down"} variant="subtle" />
        : <Fluent.Button {...shared} icon={symbol} label={children} variant={variant === "borderless" ? "subtle" : "standard"} />}
    </Fluent.OwnSize>
  );
}

export function Checkbox(props: CheckboxProps) {
  validateCheckbox(props);
  const { accessibilityLabel, children, onValueChange, style, testID, value } = props;
  const control = useControl(props);
  return <Fluent.Checkbox accessibilityLabel={accessibilityLabel} disabled={control.disabled} label={children} onValueChange={(next) => { if (control.active()) onValueChange(next); }} ref={control.ref} style={style} testID={testID} value={value} />;
}

export function Switch(props: SwitchProps) {
  const { accessibilityHint, accessibilityLabel, onValueChange, style, testID, value } = props;
  if (typeof value !== "boolean" || typeof onValueChange !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Switch requires a boolean value and onValueChange");
  const control = useControl(props);
  return <Fluent.Switch accessibilityHint={accessibilityHint} accessibilityLabel={accessibilityLabel} disabled={control.disabled} onValueChange={(next) => { if (control.active()) onValueChange(next); }} ref={control.ref} style={style} testID={testID} value={value} />;
}

function useChoice(props: SelectProps) {
  selectionIndex(props.options, props.value);
  if (typeof props.onValueChange !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected onValueChange");
  const control = useControl(props);
  const { accessibilityHint, accessibilityLabel, onValueChange, options, style, testID, value } = props;
  return { control, shared: { accessibilityHint, accessibilityLabel, disabled: control.disabled, onValueChange: (next: string) => { if (control.active()) onValueChange(next); }, options, ref: control.ref, style, testID, value } };
}
// As wide as on the other platforms.
const wide = { width: 240 };
/** WinUI's ComboBox. */
export function Select(props: SelectProps) {
  validateSelectVariant(props.variant);
  const { control, shared } = useChoice(props);
  return <Fluent.Select {...shared} onError={(cause) => control.error(nativeError(cause))} style={[wide, props.style]} subtle={props.variant === "borderless"} />;
}
export function SegmentedControl(props: SegmentedControlProps) {
  validateSegmented(props);
  const fill = props.distribution === "fill";
  return <Fluent.Segmented {...useChoice(props).shared} compact={props.size === "small"} fill={fill} style={fill ? [wide, props.style] : props.style} />;
}
/** WinUI's radio buttons have one size. */
export function RadioGroup(props: RadioGroupProps) {
  validateRadioGroup(props);
  return <Fluent.RadioGroup {...useChoice(props).shared} orientation={props.orientation} />;
}
