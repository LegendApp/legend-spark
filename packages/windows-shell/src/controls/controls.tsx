import { useStableCallback } from "../hooks";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { type AccessibilityRole, Animated, type ColorValue, type GestureResponderEvent, PanResponder, type StyleProp, StyleSheet, Text, TextInput as NativeTextInput, type TextInputProps as NativeTextInputProps, type TextStyle, View, type ViewStyle } from "react-native";

import { opaque, windowsRadius, windowsType } from "../core/theme";
import { useWindowsTheme } from "../theme";
import { useChoiceKeys, useKeyFocus } from "../useKeyFocus";
import { Icon } from "./Icon";
import { OwnSize } from "./OwnSize";
import { Press } from "./Press";

type Size = "regular" | "small" | "mini";
const buttonHeight: Record<Size, number> = { regular: 32, small: 28, mini: 24 };
/** Space and Enter press a button too, and then their event names the key. */
export const byKeyboard = ({ nativeEvent }: { nativeEvent: object }) => "key" in nativeEvent && nativeEvent.key !== undefined;
/** Arrow keys as React Native Windows names them. */
export const arrowSteps: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
export interface KeyEvent { nativeEvent: { key: string; ctrlKey?: boolean; shiftKey?: boolean } }
/** Keeps keys from what is around a control. A `ScrollView` would scroll with the arrow keys that move between a list's rows. */
export const keepsKeys = (keys: readonly string[]) => keys.flatMap((code) => [{ code }, { code, shiftKey: true }]);
/**
 * Keys a control handles itself. React Native's types leave these Windows props out.
 * A handler that reads a ref gets these two props written out, because the React Compiler takes any call during render for one that runs it.
 */
export function handlesKeys(keys: readonly string[], onKey: (key: string, event: KeyEvent["nativeEvent"]) => void): object {
  return { keyDownEvents: keepsKeys(keys), onKeyDown: ({ nativeEvent }: KeyEvent) => { if (keys.includes(nativeEvent.key)) onKey(nativeEvent.key, nativeEvent); } };
}

export interface ButtonProps {
  label?: string;
  icon?: string | number;
  iconColor?: ColorValue;
  /** `subtle` has no fill until the pointer is over it, as in toolbars. */
  variant?: "standard" | "accent" | "subtle";
  /** Shows the chevron of a button that opens a menu. */
  chevron?: boolean;
  selected?: boolean;
  disabled?: boolean;
  size?: Size;
  tooltip?: string;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  expanded?: boolean;
  onPress?: (event: GestureResponderEvent) => void;
  onBlur?: () => void;
  onHoverIn?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<View>;
}
export function Button({ accessibilityLabel, accessibilityRole = "button", chevron, disabled = false, expanded, icon, iconColor, label, onBlur, onHoverIn, onPress, ref, selected, size = "regular", style, testID, tooltip, variant = "standard" }: ButtonProps) {
  const { colors, highContrast } = useWindowsTheme();
  const accent = variant === "accent", subtle = variant === "subtle";
  const color = disabled ? (accent ? colors.onAccentDisabled : colors.textDisabled) : accent ? colors.onAccent : colors.text;
  return (
    <Press
      accessibilityLabel={accessibilityLabel ?? label ?? tooltip}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ disabled, expanded, selected }}
      disabled={disabled}
      onBlur={onBlur}
      onHoverIn={onHoverIn}
      onPress={onPress}
      ref={ref}
      style={({ hovered, pressed }) => [
        styles.button,
        { height: buttonHeight[size], paddingHorizontal: label ? (size === "regular" ? 12 : 8) : 0, minWidth: label ? undefined : buttonHeight[size] + (size === "regular" ? 6 : 0) },
        accent
          ? { backgroundColor: disabled ? colors.accentDisabled : pressed ? colors.accentPressed : hovered ? colors.accentHover : colors.accent, borderColor: "transparent" }
          : subtle
            ? { backgroundColor: pressed ? colors.subtlePressed : hovered || selected ? colors.subtleHover : "transparent", borderColor: highContrast && (hovered || selected) ? colors.accent : "transparent" }
            : { backgroundColor: disabled ? colors.controlDisabled : pressed ? colors.controlPressed : hovered ? colors.controlHover : colors.control, borderColor: colors.stroke, borderBottomColor: disabled || pressed ? colors.stroke : colors.strokeBottom },
        style,
      ]}
      testID={testID}
      tooltip={tooltip}
    >
      {icon !== undefined ? <Icon color={iconColor ?? color} name={icon} size={size === "mini" ? 12 : 16} /> : null}
      {label ? <Text numberOfLines={1} selectable={false} style={[size === "mini" ? windowsType.caption : windowsType.body, styles.shrink, { color }]}>{label}</Text> : null}
      {chevron ? <Icon color={disabled ? colors.textDisabled : colors.textSecondary} name={0xe70d} size={8} /> : null}
    </Press>
  );
}

export interface ToggleProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  label?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  /** False for a choice that Tab passes over. */
  focusable?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<View>;
}
function ToggleRow({ accessibilityHint, accessibilityLabel, children, disabled, focusable = !disabled, label, onValueChange, ref, role, style, testID, value }: ToggleProps & { role: AccessibilityRole; children: (state: { hovered: boolean; pressed: boolean }) => ReactNode }) {
  const { colors } = useWindowsTheme();
  return (
    <OwnSize style={style}>
      <Press
        accessibilityHint={accessibilityHint}
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityRole={role}
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        focusable={focusable}
        onPress={() => onValueChange(role === "radio" ? true : !value)}
        ref={ref}
        style={[styles.toggleRow, style]}
        testID={testID}
      >
        {(state) => (
          <>
            {children(state)}
            {label ? <Text selectable={false} style={[windowsType.body, styles.shrink, { color: disabled ? colors.textDisabled : colors.text }]}>{label}</Text> : null}
          </>
        )}
      </Press>
    </OwnSize>
  );
}
export function Checkbox(props: ToggleProps) {
  const { colors } = useWindowsTheme();
  const { disabled, value } = props;
  return (
    <ToggleRow {...props} role="checkbox">
      {({ hovered, pressed }) => (
        <View style={[styles.checkbox, value
          ? { backgroundColor: disabled ? colors.accentDisabled : pressed ? colors.accentPressed : hovered ? colors.accentHover : colors.accent, borderColor: "transparent" }
          : { backgroundColor: pressed ? colors.controlOffPressed : hovered ? colors.controlOffHover : colors.controlOff, borderColor: disabled ? colors.strokeStrongDisabled : colors.strokeStrong }]}
        >
          {value ? <Icon color={disabled ? colors.onAccentDisabled : colors.onAccent} name={0xe73e} size={12} /> : null}
        </View>
      )}
    </ToggleRow>
  );
}
export function Radio(props: ToggleProps) {
  const { colors } = useWindowsTheme();
  const { disabled, value } = props;
  return (
    <ToggleRow {...props} role="radio">
      {({ hovered, pressed }) => {
        const dot = pressed ? 10 : hovered ? 14 : 12;
        return (
          <View style={[styles.radio, value
            ? { backgroundColor: disabled ? colors.accentDisabled : colors.accent, borderColor: "transparent" }
            : { backgroundColor: pressed ? colors.controlOffPressed : hovered ? colors.controlOffHover : colors.controlOff, borderColor: disabled ? colors.strokeStrongDisabled : colors.strokeStrong }]}
          >
            {value ? <View style={{ backgroundColor: disabled ? colors.onAccentDisabled : colors.onAccent, borderRadius: dot / 2, height: dot, width: dot }} /> : null}
          </View>
        );
      }}
    </ToggleRow>
  );
}
export function Switch(props: ToggleProps) {
  const { animations, colors } = useWindowsTheme();
  const { disabled, value } = props;
  const [position] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    if (!animations) { position.setValue(value ? 1 : 0); return; }
    const animation = Animated.timing(position, { duration: 160, toValue: value ? 1 : 0, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [animations, position, value]);
  return (
    <ToggleRow {...props} role="switch">
      {({ hovered, pressed }) => {
        const knob = hovered || pressed ? 14 : 12;
        return (
          <View style={[styles.switch, value
            ? { backgroundColor: disabled ? colors.accentDisabled : pressed ? colors.accentPressed : hovered ? colors.accentHover : colors.accent, borderColor: "transparent" }
            : { backgroundColor: pressed ? colors.controlOffPressed : hovered ? colors.controlOffHover : colors.controlOff, borderColor: disabled ? colors.strokeStrongDisabled : colors.strokeStrong }]}
          >
            <Animated.View style={{ backgroundColor: value ? (disabled ? colors.onAccentDisabled : colors.onAccent) : disabled ? colors.textDisabled : colors.textSecondary, borderRadius: 7, height: knob, transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [9 - knob / 2, 29 - knob / 2] }) }], width: knob }} />
          </View>
        );
      }}
    </ToggleRow>
  );
}

export interface Choice { label: string; value: string; symbol?: string }
export interface ChoiceProps {
  options: readonly Choice[];
  value: string | null;
  onValueChange: (value: string) => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: Ref<View>;
}
/** Tab stops once, at the chosen option. Left, Right, Up and Down choose the option beside it. */
export function useOptions({ disabled, onValueChange, options, value }: Pick<ChoiceProps, "disabled" | "onValueChange" | "options" | "value">) {
  const views = useRef<Record<string, View | null>>({});
  const next = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Only the chosen option can have the keyboard, so the focus follows once it is.
    if (value !== null && next.current === value) views.current[value]?.focus();
    next.current = undefined;
  }, [value]);
  const chosen = options.findIndex((option) => option.value === value);
  const choose = (option: Choice | undefined) => {
    if (!option || disabled || option.value === value) return;
    next.current = option.value;
    onValueChange(option.value);
  };
  return {
    choose,
    group: {
      ...useChoiceKeys(),
      keyDownEvents: keepsKeys(Object.keys(arrowSteps)),
      onKeyDown: ({ nativeEvent: { key } }: KeyEvent) => { if (arrowSteps[key]) choose(options[chosen + arrowSteps[key]]); },
    },
    optionProps: (index: number) => ({ focusable: !disabled && index === Math.max(0, chosen), ref: (view: View | null) => { views.current[options[index].value] = view; } }),
  };
}
export function RadioGroup({ orientation = "vertical", ...props }: ChoiceProps & { orientation?: "vertical" | "horizontal" }) {
  const { accessibilityLabel, disabled, options, ref, style, testID, value } = props;
  const { choose, group, optionProps } = useOptions(props);
  return (
    <View accessibilityLabel={accessibilityLabel} accessibilityRole="radiogroup" ref={ref} style={[orientation === "horizontal" && styles.radioRow, style]} testID={testID} {...group}>
      {options.map((option, index) => <Radio {...optionProps(index)} disabled={disabled} key={option.value} label={option.label} onValueChange={() => choose(option)} value={option.value === value} />)}
    </View>
  );
}
/** WinUI's segmented control: the chosen segment is a raised button with an accent line under it. */
export function Segmented({ compact = false, fill = false, iconsOnly = false, ...props }: ChoiceProps & { compact?: boolean; fill?: boolean; iconsOnly?: boolean }) {
  const { colors } = useWindowsTheme();
  const { accessibilityLabel, disabled, options, ref, style, testID, value } = props;
  const { choose, group, optionProps } = useOptions(props);
  return (
    <OwnSize style={[fill && styles.stretch, style]}>
      <View accessibilityLabel={accessibilityLabel} accessibilityRole="tablist" ref={ref} style={[styles.segments, { backgroundColor: colors.controlOff, borderColor: colors.stroke, height: compact ? 28 : 32 }, fill && styles.stretch, style]} testID={testID} {...group}>
        {options.map((option, index) => {
          const selected = option.value === value;
          const color = disabled ? colors.textDisabled : colors.text;
          const icon = option.symbol && iconsOnly;
          return (
            <Press
              {...optionProps(index)}
              accessibilityLabel={option.label}
              accessibilityRole="tab"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={option.value}
              onPress={() => choose(option)}
              style={({ hovered, pressed }) => [styles.segment, fill && styles.fill, { backgroundColor: selected ? colors.controlSolid : pressed ? colors.subtlePressed : hovered ? colors.subtleHover : "transparent", borderColor: selected ? colors.stroke : "transparent" }]}
              tooltip={icon ? option.label : undefined}
            >
              {option.symbol && (iconsOnly || !option.label) ? <Icon color={color} name={option.symbol} size={16} /> : <Text numberOfLines={1} selectable={false} style={[windowsType.body, styles.shrink, { color }]}>{option.label}</Text>}
              {selected ? <View style={[styles.segmentLine, { backgroundColor: disabled ? colors.accentDisabled : colors.accent }]} /> : null}
            </Press>
          );
        })}
      </View>
    </OwnSize>
  );
}

export interface TextBoxProps extends Omit<NativeTextInputProps, "editable" | "style"> {
  disabled?: boolean;
  /** `borderless` leaves the frame to the caller. */
  variant?: "default" | "borderless" | "search";
  style?: StyleProp<ViewStyle & Pick<TextStyle, "color" | "fontSize">>;
  ref?: Ref<NativeTextInput>;
}
export function TextBox({ disabled = false, multiline, onBlur, onChangeText, onFocus, placeholder, ref, style, value, variant = "default", ...props }: TextBoxProps) {
  const { colors } = useWindowsTheme();
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const input = useRef<NativeTextInput>(null);
  const { color, fontSize, ...frame } = (StyleSheet.flatten(style) ?? {}) as ViewStyle & Pick<TextStyle, "color" | "fontSize">;
  const bare = variant === "borderless";
  const setRef = (view: NativeTextInput | null) => {
    input.current = view;
    if (typeof ref === "function") ref(view); else if (ref) ref.current = view;
  };
  return (
    <View
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={[
        styles.textBox,
        { height: multiline ? 80 : 32 },
        !bare && { backgroundColor: disabled ? colors.controlDisabled : focused ? colors.controlFocused : hovered ? colors.controlHover : colors.control, borderColor: colors.stroke, borderWidth: 1 },
        frame,
      ]}
    >
      {variant === "search" ? <View style={styles.searchIcon}><Icon color={colors.textSecondary} name={0xe721} size={12} /></View> : null}
      <NativeTextInput
        {...props}
        cursorColor={colors.text}
        editable={!disabled}
        multiline={multiline}
        onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        onChangeText={onChangeText}
        onFocus={(event) => { setFocused(true); onFocus?.(event); }}
        placeholder={placeholder}
        placeholderTextColor={disabled ? colors.textDisabled : colors.textSecondary}
        ref={setRef}
        selectionColor={colors.selection}
        // The native field ignores transparency in its text color.
        style={[windowsType.body, styles.input, multiline && styles.multiline, bare && styles.bareInput, { color: color && !disabled ? color : opaque(disabled ? colors.textDisabled : colors.text, colors.window) }, fontSize !== undefined && { fontSize, lineHeight: undefined }]}
        value={value}
        // The box draws its own focus line, as WinUI's does.
        {...{ enableFocusRing: false }}
      />
      {variant === "search" && value && !disabled ? <Button accessibilityLabel="Clear" icon={0xe711} iconColor={colors.textSecondary} onPress={() => { onChangeText?.(""); input.current?.focus(); }} size="mini" style={styles.clear} variant="subtle" /> : null}
      {bare ? null : <View pointerEvents="none" style={[styles.textLine, { backgroundColor: disabled ? "transparent" : focused ? colors.accent : colors.strokeStrong, height: focused ? 2 : 1 }]} />}
    </View>
  );
}

export interface SliderProps {
  value: number;
  minimumValue?: number;
  maximumValue?: number;
  step?: number;
  onValueChange: (value: number) => void;
  onSlidingComplete?: (value: number) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}
export function Slider({ accessibilityLabel, disabled = false, maximumValue = 1, minimumValue = 0, onSlidingComplete, onValueChange, step = 0, style, testID, value }: SliderProps) {
  const { colors } = useWindowsTheme();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(false);
  const range = maximumValue - minimumValue;
  const clamp = (next: number) => {
    const stepped = step > 0 ? minimumValue + Math.round((next - minimumValue) / step) * step : next;
    return Math.min(maximumValue, Math.max(minimumValue, Number(stepped.toFixed(10))));
  };
  const change = useStableCallback((x: number) => {
    const next = clamp(minimumValue + ((x - sliderThumb / 2) / Math.max(1, width - sliderThumb)) * range);
    if (next !== value) onValueChange(next);
    return next;
  });
  const view = useRef<View>(null);
  const takeFocus = useStableCallback(() => view.current?.focus());
  const focus = useKeyFocus("slider", {});
  const complete = useStableCallback((last: number) => onSlidingComplete?.(last));
  const [responder] = useState(() => {
    let start = 0, last = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: ({ nativeEvent }) => { takeFocus(); setActive(true); start = nativeEvent.locationX; last = change(start); },
      onPanResponderMove: (_event, { dx }) => { last = change(start + dx); },
      onPanResponderRelease: () => { setActive(false); complete(last); },
      onPanResponderTerminate: () => { setActive(false); complete(last); },
    });
  });
  const fraction = range > 0 ? Math.min(1, Math.max(0, (value - minimumValue) / range)) : 0;
  const move = (steps: number) => { const next = clamp(value + steps * (step || range / 20)); if (next !== value) { onValueChange(next); onSlidingComplete?.(next); } };
  const fill = disabled ? colors.accentDisabled : colors.accent;
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="adjustable"
      accessibilityState={{ disabled }}
      // React Native only takes whole numbers here.
      accessibilityValue={[minimumValue, maximumValue, value].every(Number.isInteger) ? { max: maximumValue, min: minimumValue, now: value } : { max: 100, min: 0, now: Math.round(((value - minimumValue) / (maximumValue - minimumValue)) * 100) }}
      accessible
      focusable={!disabled}
      {...focus}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      ref={view}
      style={[styles.slider, style]}
      testID={testID}
      {...(disabled ? {} : responder.panHandlers)}
      {...handlesKeys([...Object.keys(arrowSteps), "Home", "End"], (key) => {
        if (disabled) return;
        if (key === "Home") move(-Infinity); else if (key === "End") move(Infinity);
        // Up raises the value, unlike in a list.
        else move(key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : arrowSteps[key]);
      })}
    >
      <View pointerEvents="none" style={[styles.track, { backgroundColor: disabled ? colors.strokeStrongDisabled : colors.track }]}>
        <View style={[styles.trackFill, { backgroundColor: fill, width: `${fraction * 100}%` }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { backgroundColor: colors.controlSolid, borderColor: colors.stroke, left: fraction * Math.max(0, width - sliderThumb) }]}>
        <View style={{ backgroundColor: fill, borderRadius: 7, height: active ? 10 : 12, width: active ? 10 : 12 }} />
      </View>
    </View>
  );
}

/** `value` is 0 to 1. Without one the bar keeps moving. */
export function ProgressBar({ accessibilityLabel, style, testID, value }: { value?: number | null; accessibilityLabel?: string; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { animations, colors } = useWindowsTheme();
  const indeterminate = value === undefined || value === null;
  const [width, setWidth] = useState(0);
  const [position] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!indeterminate || !width || !animations) return;
    position.setValue(0);
    const animation = Animated.loop(Animated.timing(position, { duration: 1800, toValue: 1, useNativeDriver: true }));
    animation.start();
    return () => animation.stop();
  }, [animations, indeterminate, position, width]);
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="progressbar"
      accessibilityState={{ busy: indeterminate }}
      accessibilityValue={indeterminate ? undefined : { max: 100, min: 0, now: Math.round(value * 100) }}
      accessible
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={[styles.progress, style]}
      testID={testID}
    >
      <View style={[styles.progressTrack, { backgroundColor: colors.track }]} />
      {indeterminate
        ? <Animated.View style={[styles.progressFill, { backgroundColor: colors.accent, transform: [{ translateX: animations ? position.interpolate({ inputRange: [0, 1], outputRange: [-width * 0.4, width] }) : width * 0.3 }], width: width * 0.4 }]} />
        : <View style={[styles.progressFill, { backgroundColor: colors.accent, width: `${Math.min(1, Math.max(0, value)) * 100}%` }]} />}
    </View>
  );
}

const sliderThumb = 22;
const styles = StyleSheet.create({
  bareInput: { paddingHorizontal: 0 },
  button: { alignItems: "center", borderRadius: windowsRadius.control, borderWidth: 1, flexDirection: "row", gap: 8, justifyContent: "center" },
  checkbox: { alignItems: "center", borderRadius: windowsRadius.control, borderWidth: 1, height: 20, justifyContent: "center", width: 20 },
  clear: { alignSelf: "center", marginRight: 3 },
  fill: { flex: 1 },
  input: { borderWidth: 0, flex: 1, minWidth: 0, paddingHorizontal: 11, paddingVertical: 5 },
  multiline: { textAlignVertical: "top" },
  progress: { height: 3, justifyContent: "center", overflow: "hidden", width: "100%" },
  progressFill: { borderRadius: 1.5, height: 3, left: 0, position: "absolute" },
  progressTrack: { height: 1, width: "100%" },
  radio: { alignItems: "center", borderRadius: 10, borderWidth: 1, height: 20, justifyContent: "center", width: 20 },
  radioRow: { flexDirection: "row", gap: 16 },
  searchIcon: { justifyContent: "center", paddingLeft: 11 },
  segment: { alignItems: "center", borderRadius: windowsRadius.control, borderWidth: 1, height: "100%", justifyContent: "center", minWidth: 36, paddingHorizontal: 11 },
  segmentLine: { borderRadius: 1.5, bottom: 0, height: 3, position: "absolute", width: 16 },
  segments: { borderRadius: windowsRadius.control, borderWidth: 1, flexDirection: "row" },
  shrink: { flexShrink: 1 },
  slider: { height: 32, justifyContent: "center", minWidth: 80 },
  stretch: { alignSelf: "stretch" },
  switch: { borderRadius: 10, borderWidth: 1, height: 20, justifyContent: "center", width: 40 },
  textBox: { borderRadius: windowsRadius.control, flexDirection: "row", overflow: "hidden", width: 240 },
  textLine: { bottom: 0, left: 0, position: "absolute", right: 0 },
  thumb: { alignItems: "center", borderRadius: sliderThumb / 2, borderWidth: 1, height: sliderThumb, justifyContent: "center", position: "absolute", width: sliderThumb },
  toggleRow: { alignItems: "center", borderRadius: windowsRadius.control, flexDirection: "row", gap: 8, minHeight: 32 },
  track: { borderRadius: 2, height: 4, marginHorizontal: sliderThumb / 2, overflow: "hidden" },
  trackFill: { height: 4 },
});
