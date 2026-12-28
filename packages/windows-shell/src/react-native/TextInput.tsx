import type { ComponentProps } from "react";
import { type ColorValue, processColor, type StyleProp, StyleSheet, type TextStyle } from "react-native";
import NativeTextInput from "@legendapp/spark/react-native-windows/Libraries/Components/TextInput/TextInput";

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

/**
 * Metro puts this in place of React Native's `TextInput`, for the same reason as `Text`. Every other platform keeps a press on
 * a field from what is around it.
 */
function TextInput({ style, ...props }: ComponentProps<typeof NativeTextInput>) {
  const { backgroundColor = "transparent", color } = StyleSheet.flatten(style) ?? {};
  return <NativeTextInput onStartShouldSetResponder={() => true} {...props} style={windowsFont([paddedStyle(style), backgroundColor === "transparent" && isLight(color) && { backgroundColor: almostClearBlack }])} />;
}
export default Object.assign(TextInput, { State: NativeTextInput.State });
