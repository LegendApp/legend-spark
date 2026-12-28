import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

const placed = ["alignSelf", "flex", "flexGrow", "flexShrink", "position", "width"] as const;

/** Keeps a control as wide as its content, as on the Mac, where a column does not stretch it and a row can still center it. */
export function OwnSize({ children, style }: { children: ReactNode; style: StyleProp<ViewStyle> }) {
  const own = StyleSheet.flatten(style);
  return own && placed.some((name) => own[name] !== undefined) ? children : <View style={styles.hug}>{children}</View>;
}

const styles = StyleSheet.create({ hug: { alignItems: "flex-start" } });
