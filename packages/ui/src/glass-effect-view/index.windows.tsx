import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { useWindowsTheme } from "@legendapp/spark-windows-shell";
import { StyleSheet, View } from "react-native";

import { useControl } from "../control";
import type { GlassViewProps } from "./index";

export type * from "./index";
export const getGlassAvailability = (): Availability => ({ available: true });

const clearOpacity = "b3";
/** WinUI's flyout surface. Mica is the window's, and a view cannot blur what is behind it. */
export function GlassView({ children, glassStyle = "regular", onError, ref, style, tintColor, ...props }: GlassViewProps) {
  if (glassStyle !== "regular" && glassStyle !== "clear") throw new SparkError("E_INVALID_ARGUMENT", "Invalid glass style");
  const control = useControl({ onError, ref });
  const { colors, highContrast, transparency } = useWindowsTheme();
  const { borderRadius } = StyleSheet.flatten(style) ?? {};
  const clear = glassStyle === "clear" && transparency;
  return (
    <View {...props} ref={control.ref} style={[{ backgroundColor: clear ? colors.flyout + clearOpacity : colors.flyout }, highContrast && { borderColor: colors.surfaceStroke, borderWidth: 1 }, style]}>
      {tintColor !== undefined && !highContrast ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.tint, { backgroundColor: tintColor, borderRadius }]} /> : null}
      {children}
    </View>
  );
}

// Glass lets some of what is behind show through its tint.
const styles = StyleSheet.create({ tint: { opacity: 0.6 } });
