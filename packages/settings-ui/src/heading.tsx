import { PlatformColor, StyleSheet, Text, View } from "react-native";

export const settingsRowInset = 12;
export const settingsHeadingGap = 10;
export const settingsTitleBarHeight = 52;

export function SettingsHeading({ title, variant }: { title: string; variant: "page" | "section" }) {
  const heading = <Text accessibilityRole="header" style={[styles.inset, styles[variant], { color: PlatformColor("labelColor") }]}>{title}</Text>;
  return variant === "page" ? <View style={styles.pageRow}>{heading}</View> : heading;
}

const styles = StyleSheet.create({
  inset: { marginHorizontal: settingsRowInset },
  pageRow: { height: settingsTitleBarHeight, justifyContent: "center" },
  page: { fontSize: 20, lineHeight: 24, fontWeight: "700" },
  section: { fontSize: 13, lineHeight: 16, fontWeight: "600" },
});
