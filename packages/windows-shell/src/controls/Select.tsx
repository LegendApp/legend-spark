import { useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { windowsRadius, windowsType } from "../core/theme";
import { showMenu } from "../native/shell";
import { useShellWindowId, useWindowsTheme } from "../theme";
import { useChoiceKeys } from "../useKeyFocus";
import { arrowSteps, byKeyboard, type ChoiceProps, keepsKeys, type KeyEvent } from "./controls";
import { Icon } from "./Icon";
import { Press } from "./Press";

const listKeys = keepsKeys([...Object.keys(arrowSteps), "Home", "End", "F4"]);

/** WinUI's ComboBox. The list is a native menu, so it may reach outside the window. */
export function Select({ accessibilityHint, accessibilityLabel, disabled = false, onError = console.error, onValueChange, options, ref, size = "regular", style, subtle = false, testID, value }: ChoiceProps & { size?: "regular" | "small"; subtle?: boolean; onError?: (error: unknown) => void }) {
  const { colors, dark } = useWindowsTheme();
  const windowId = useShellWindowId();
  const [open, setOpen] = useState(false);
  const box = useRef<View>(null);
  useImperativeHandle(ref, () => box.current!);
  const chosen = options.findIndex((option) => option.value === value);
  const choose = (index: number) => { if (options[index] && index !== chosen) onValueChange(options[index].value); };
  const show = (keyboard: boolean) => {
    if (open || disabled) return;
    box.current?.measureInWindow((x, y, width, height) => {
      setOpen(true);
      showMenu({
        dark, keyboard, minWidth: width, windowId, x, y: y + height,
        items: options.map((option, index) => ({ checked: index === chosen, enabled: true, key: String(index), label: option.label, type: "radio" })),
      }).then((result) => { if ("key" in result) choose(Number(result.key)); }).catch(onError).finally(() => setOpen(false));
    });
  };
  const color = disabled ? colors.textDisabled : colors.text;
  return (
    <Press
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="combobox"
      accessibilityState={{ disabled, expanded: open }}
      accessibilityValue={{ text: options[chosen]?.label }}
      disabled={disabled}
      onPress={(event) => show(byKeyboard(event))}
      ref={box}
      style={({ hovered, pressed }) => [
        styles.box,
        size === "small" && styles.small,
        subtle
          ? { backgroundColor: pressed ? colors.subtlePressed : hovered || open ? colors.subtleHover : "transparent", borderColor: "transparent" }
          : { backgroundColor: disabled ? colors.controlDisabled : pressed ? colors.controlPressed : hovered ? colors.controlHover : colors.control, borderBottomColor: colors.strokeBottom, borderColor: colors.stroke },
        style,
      ]}
      testID={testID}
      {...useChoiceKeys()}
      // As in WinUI, the arrows change the value and F4 opens the list.
      {...{ keyDownEvents: listKeys, onKeyDown: ({ nativeEvent: { key } }: KeyEvent) => {
        if (key === "F4") show(true);
        else if (disabled) return;
        else if (key === "Home") choose(0);
        else if (key === "End") choose(options.length - 1);
        else if (arrowSteps[key]) choose(chosen + arrowSteps[key]);
      } }}
    >
      <Text numberOfLines={1} selectable={false} style={[size === "small" ? windowsType.caption : windowsType.body, styles.label, { color }]}>{options[chosen]?.label}</Text>
      <View style={styles.chevron}><Icon color={disabled ? colors.textDisabled : colors.textSecondary} name={0xe70d} size={size === "small" ? 8 : 12} /></View>
    </Press>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", borderRadius: windowsRadius.control, borderWidth: 1, flexDirection: "row", height: 32, minWidth: 120, paddingLeft: 11, paddingRight: 10 },
  chevron: { marginLeft: 8 },
  label: { flex: 1 },
  small: { height: 24, minWidth: 0, paddingLeft: 8, paddingRight: 8 },
});
