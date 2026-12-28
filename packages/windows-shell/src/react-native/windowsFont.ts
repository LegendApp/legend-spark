import { type StyleProp, StyleSheet, type TextStyle } from "react-native";

import { fonts } from "../core/fonts";

const interfaceFont = { fontFamily: fonts.interface };
const unseen = { fontSize: 0.01 };

const named = (font: string, names: readonly string[]) => names.map((name) => [name, font] as const);
/** Names of the Mac and of CSS that Windows does not know. */
const replaced = new Map([
  ...named(fonts.code, ["Menlo", "SF Mono", "SFMono-Regular", "Monaco", "ui-monospace"]),
  ...named("Courier New", ["Courier"]),
  ...named(fonts.interface, ["Helvetica", "Helvetica Neue", "SF Pro", "SF Pro Text", "system-ui", "ui-sans-serif", "-apple-system"]),
  ...named(fonts.display, ["SF Pro Display"]),
  ...named("Georgia", ["New York", "ui-serif"]),
]);

/**
 * The style with a font Windows has. Text inside other text has that text's font when it names none. A list of fonts counts
 * as its first name. A size of 0 would end the app, so it becomes one too small to see.
 */
export function windowsFont(style: StyleProp<TextStyle>, nested = false): StyleProp<TextStyle> {
  const { fontFamily, fontSize } = StyleSheet.flatten(style) ?? {};
  const visible = fontSize !== undefined && fontSize <= 0 ? [style, unseen] : style;
  if (!fontFamily) return nested ? visible : [visible, interfaceFont];
  const first = fontFamily.split(",", 1)[0].trim();
  const font = replaced.get(first) ?? first;
  return font === fontFamily ? visible : [visible, { fontFamily: font }];
}
