import { SegmentedControl, Select, Switch } from "@legendapp/spark-ui";
import { selectionIndex } from "@legendapp/spark-ui/src/select";
import { Icon, Press, useOptions, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark-windows-shell";
import { Children, type ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { SettingsImageChoiceRowProps, SettingsRowProps, SettingsSectionProps, SettingsSegmentedRowProps, SettingsSelectRowProps, SettingsSwitchRowProps } from "./rows";
export type * from "./rows";

const infoIcon = 0xe946;

/** Each row is a card of its own, as in Windows Settings. */
export function SettingsSection({ children, title }: SettingsSectionProps) {
  const { colors } = useWindowsTheme();
  return (
    <View>
      {title ? <Text accessibilityRole="header" style={[windowsType.bodyStrong, styles.sectionTitle, { color: colors.text }]}>{title}</Text> : null}
      <View style={styles.rows}>{Children.toArray(children)}</View>
    </View>
  );
}

type RowText = Pick<SettingsRowProps, "label" | "description" | "info">;
function Row({ children, description, disabled, info, label, wide }: RowText & { children?: ReactNode; disabled?: boolean; wide?: boolean }) {
  const { colors } = useWindowsTheme();
  return (
    <View style={[styles.row, wide && styles.wideRow, { backgroundColor: colors.card, borderColor: colors.cardStroke }]}>
      <View style={styles.rowText}>
        <View style={styles.labelLine}>
          <Text style={[windowsType.body, styles.shrink, { color: disabled ? colors.textDisabled : colors.text }]}>{label}</Text>
          {info ? <View accessibilityLabel={info} accessible {...{ tooltip: info }}><Icon color={colors.textSecondary} name={infoIcon} size={14} /></View> : null}
        </View>
        {description ? <Text style={[windowsType.caption, { color: disabled ? colors.textDisabled : colors.textSecondary }]}>{description}</Text> : null}
      </View>
      {children === undefined || children === null ? null : <View style={[styles.control, wide && styles.wideControl]}>{children}</View>}
    </View>
  );
}
export const SettingsRow = (props: SettingsRowProps) => <Row {...props} />;

const named = ({ description, info, label }: RowText) => ({ accessibilityHint: [description, info].filter(Boolean).join(" ") || undefined, accessibilityLabel: label });

/** The state is in words beside the switch, as in Windows Settings. */
export function SettingsSwitchRow({ disabled, onValueChange, value, ...text }: SettingsSwitchRowProps) {
  const { colors } = useWindowsTheme();
  return (
    <Row {...text} disabled={disabled}>
      <View style={styles.switch}>
        <Text accessible={false} selectable={false} style={[windowsType.body, { color: disabled ? colors.textDisabled : colors.text }]}>{value ? "On" : "Off"}</Text>
        <Switch {...named(text)} disabled={disabled} onValueChange={onValueChange} value={value} />
      </View>
    </Row>
  );
}
export function SettingsSelectRow({ disabled, onValueChange, options, value, ...text }: SettingsSelectRowProps) {
  return <Row {...text} disabled={disabled}><Select {...named(text)} disabled={disabled} onValueChange={onValueChange} options={options} value={value} /></Row>;
}
export function SettingsSegmentedRow({ disabled, onValueChange, options, value, ...text }: SettingsSegmentedRowProps) {
  return <Row {...text} disabled={disabled}><SegmentedControl {...named(text)} disabled={disabled} onValueChange={onValueChange} options={options} value={value} /></Row>;
}
export function SettingsImageChoiceRow({ disabled = false, onValueChange, options, value, ...text }: SettingsImageChoiceRowProps) {
  const { colors } = useWindowsTheme();
  const chosen = selectionIndex(options.map(({ image: _, ...option }) => option), value);
  const { choose, group, optionProps } = useOptions({ disabled, onValueChange, options, value });
  return (
    <Row {...text} disabled={disabled} wide>
      <View {...named(text)} accessibilityRole="radiogroup" style={styles.choices} {...group}>
        {options.map((option, index) => (
          <Press
            {...optionProps(index)}
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: index === chosen, disabled }}
            disabled={disabled}
            key={option.value}
            onPress={() => choose(option)}
            style={styles.choice}
          >
            {({ hovered }) => (
              <>
                <View style={[styles.frame, { borderColor: index === chosen ? disabled ? colors.accentDisabled : colors.accent : hovered ? colors.strokeStrong : "transparent" }]}>
                  <Image accessible={false} resizeMode="cover" source={option.image} style={[styles.image, { borderColor: colors.stroke, opacity: disabled ? 0.5 : 1 }]} />
                </View>
                <Text selectable={false} style={[windowsType.caption, styles.centered, { color: disabled ? colors.textDisabled : colors.text }]}>{option.label}</Text>
              </>
            )}
          </Press>
        ))}
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  centered: { textAlign: "center" },
  choice: { alignItems: "center", borderRadius: windowsRadius.control, gap: 4, padding: 4 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  control: { alignItems: "flex-end", flexShrink: 1 },
  frame: { borderRadius: 6, borderWidth: 2, padding: 2 },
  image: { borderRadius: windowsRadius.control, borderWidth: 1, height: 54, width: 88 },
  labelLine: { alignItems: "center", flexDirection: "row", gap: 6 },
  row: { alignItems: "center", borderRadius: windowsRadius.control, borderWidth: 1, flexDirection: "row", gap: 24, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  rows: { gap: 3 },
  sectionTitle: { marginBottom: 8 },
  shrink: { flexShrink: 1 },
  switch: { alignItems: "center", flexDirection: "row", gap: 12 },
  wideControl: { alignItems: "flex-start" },
  wideRow: { alignItems: "stretch", flexDirection: "column", gap: 12 },
});
