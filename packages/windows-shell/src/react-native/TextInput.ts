import { type TextInputProps, type ColorValue, processColor, type StyleProp, StyleSheet, type TextStyle } from "react-native";

import { windowsFont } from "./windowsFont";

/** React Native Windows leaves the left padding out of the width it has for text, which then runs that much into the right padding. */
function paddedStyle(style: StyleProp<TextStyle>) {
  const { padding, paddingHorizontal = padding, paddingLeft = paddingHorizontal, paddingRight = paddingHorizontal } = StyleSheet.flatten(style) ?? {};
  return typeof paddingLeft === "number" && paddingLeft ? [style, { paddingRight: paddingLeft + (typeof paddingRight === "number" ? paddingRight : 0) }] : style;
}

/** Windows mixes the color behind selected text with the field's own, and takes white for a field without one, so light text vanishes. */
const almostClearBlack = "#20202001";
function isLight(color: ColorValue | undefined) {
  const value = processColor(color);
  return typeof value === "number" && ((value >> 16) & 255) * 0.3 + ((value >> 8) & 255) * 0.59 + (value & 255) * 0.11 > 128;
}

export function windowsInputStyle(style: TextInputProps["style"]) {
  const { backgroundColor = "transparent", color } = StyleSheet.flatten(style) ?? {};
  return windowsFont([paddedStyle(style), backgroundColor === "transparent" && isLight(color) && { backgroundColor: almostClearBlack }]);
}
