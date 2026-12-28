import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { type ColorValue, StyleSheet, Text, View } from "react-native";

import { type SymbolDrawing, symbolDrawing } from "../core/symbols";
import { fonts } from "../core/fonts";
import { optionalSvg } from "../svg";
import { useWindowsColors } from "../theme";

const character = (code: number) => String.fromCharCode(code);

export interface IconProps {
  /** An SF Symbol name, or the code of a character in Segoe Fluent Icons. */
  name: string | number;
  size?: number;
  color?: ColorValue;
}

function Drawing({ color, drawing, size }: { color: ColorValue; drawing: SymbolDrawing; size: number }) {
  const { window } = useWindowsColors();
  const box = { height: size, width: size };
  if (typeof drawing === "number") {
    return <Text accessible={false} allowFontScaling={false} selectable={false} style={[styles.glyph, box, { color, fontSize: size }]}>{character(drawing)}</Text>;
  }
  if ("path" in drawing) {
    const svg = optionalSvg();
    if (!svg) return <View style={box} />;
    return <svg.Svg height={size} viewBox="0 0 16 16" width={size}><svg.Path d={drawing.path} fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.1} /></svg.Svg>;
  }
  const filled = "filled" in drawing && drawing.filled;
  return (
    <View style={[styles.circle, box, { borderColor: color, borderRadius: size / 2 }, filled && { backgroundColor: color }]}>
      <Drawing color={filled ? window : color} drawing={drawing.circle} size={Math.round(size * 0.56)} />
    </View>
  );
}

/** Why `Icon` draws nothing for an SF Symbol. */
export function iconError(name: string): SparkError | undefined {
  const drawing = symbolDrawing(name);
  if (drawing === undefined) return new SparkError("E_NOT_FOUND", `Windows has no icon for the symbol "${name}"`);
  return typeof drawing === "object" && "path" in drawing && !optionalSvg() ? new SparkError("E_MODULE_UNAVAILABLE", `The Windows icon for "${name}" needs react-native-svg`) : undefined;
}
/** The Windows icon that means what an SF Symbol does. A few are drawings, which need the app to have `react-native-svg`. */
export function Icon({ color, name, size = 16 }: IconProps) {
  const { text } = useWindowsColors();
  const drawing = typeof name === "number" ? name : symbolDrawing(name);
  return drawing === undefined ? <View style={{ height: size, width: size }} /> : <Drawing color={color ?? text} drawing={drawing} size={size} />;
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", borderWidth: 1, justifyContent: "center" },
  glyph: { fontFamily: fonts.icons, textAlign: "center" },
});
