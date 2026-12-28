import type { StyleProp, TextStyle, ViewStyle } from "react-native";
import { StyleSheet } from "react-native";

const insets = /^(padding|border.*Width$)/;
/** What stays on the text: how it is written, and what only a view with children would follow. */
const ofText = /^(color|font|letterSpacing|lineHeight|text|includeFontPadding|verticalAlign|writingDirection|userSelect|alignItems|alignContent|justifyContent|flexDirection|flexWrap|gap|rowGap|columnGap)/;

/** The style in two parts when text has padding or a border: the box around it and the text itself. */
export function boxStyle(style: StyleProp<TextStyle>): { box: ViewStyle; text: TextStyle } | undefined {
  const entries = Object.entries(StyleSheet.flatten(style) ?? {});
  if (!entries.some(([name, value]) => value && insets.test(name))) return undefined;
  return { box: Object.fromEntries(entries.filter(([name]) => !ofText.test(name))), text: Object.fromEntries(entries.filter(([name]) => ofText.test(name))) };
}
