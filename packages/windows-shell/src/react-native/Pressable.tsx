import type { ComponentProps } from "react";
import type { AccessibilityState, View } from "react-native";
import NativePressable from "@legendapp/spark/react-native-windows/Libraries/Components/Pressable/Pressable";

import { rowName } from "../core/rowName";
import { useKeyFocus } from "../useKeyFocus";

/** What Narrator can ask of a control with a state. React Native only passes on what the control names, and takes one that names `toggle` for a switch. */
const stateActions = (state: AccessibilityState = {}) => [
  ...state.checked === undefined ? [] : ["toggle"], ...state.selected === undefined ? [] : ["select"], ...state.expanded === undefined ? [] : ["expand", "collapse"],
].map((name) => ({ name }));

/**
 * Metro puts this in place of React Native's `Pressable`, which ignores presses from Narrator and other UI Automation clients.
 * Like AppKit, it takes its name from the text inside when it has none.
 * Space and Enter press the one reached with Tab, also where they are shortcuts.
 * As in Windows it takes the keyboard when the mouse goes down. React Native takes it after `onPress`, from what that opened.
 */
export default function Pressable(props: ComponentProps<typeof NativePressable>) {
  const focus = useKeyFocus("button", props);
  const { "aria-label": label, accessibilityLabel = label, accessibilityState, accessible, children } = props;
  const name = accessibilityLabel ?? (accessible === false ? undefined : rowName(typeof children === "function" ? children({ pressed: false }) : children) || undefined);
  const press = props.disabled ? undefined : props.onPress ?? undefined;
  const takeFocus = props.focusable !== false && props.focusOnPress !== false;
  return (
    <NativePressable
      accessibilityActions={press && stateActions(accessibilityState)}
      onAccessibilityAction={press}
      onAccessibilityTap={press}
      {...props}
      {...focus}
      accessibilityLabel={name}
      focusOnPress={false}
      onPressIn={(event) => { if (takeFocus) (event.currentTarget as unknown as View).focus(); props.onPressIn?.(event); }}
    />
  );
}
