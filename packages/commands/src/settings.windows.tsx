import { Button, useWindowsTheme, windowsRadius, windowsType } from "@legendapp/spark-windows-shell";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { bindingKey, formatHotkey, getDefaultHotkeyBindings, getHotkeyBindingConflicts, hotkeyBindingListsEqual, limitHotkeyBindings, normalizeHotkeyBindings, type HotkeyDefinition } from "./bindings";
import { useHotkeyCapture, type HotkeyBindingsSettingsPageProps, type HotkeyCaptureProps } from "./capture";

const removeIcon = 0xe711;

/** Records the next shortcut while it is chosen. Escape keeps the one before. */
export function HotkeyCapture(props: HotkeyCaptureProps) {
  const { blur, isCapturing, label, start } = useHotkeyCapture(props);
  return <Button disabled={props.disabled} label={label} onBlur={blur} onPress={() => { if (!isCapturing) start(); }} selected={isCapturing} style={styles.capture} />;
}

interface CommandRowProps<Id extends string> {
  bindings: readonly string[];
  conflicts: readonly string[];
  defaults: readonly string[];
  definition: HotkeyDefinition<Id>;
  limit?: number;
  onCaptureChange?: (capturing: boolean) => void;
  onChange: (values: readonly string[]) => void;
}
function CommandRow<Id extends string>({ bindings, conflicts, defaults, definition: { description, title }, limit, onCaptureChange, onChange }: CommandRowProps<Id>) {
  const { colors } = useWindowsTheme();
  const [adding, setAdding] = useState(false);
  // A command with one shortcut always shows its field.
  const empty = limit === 1 && !bindings.length;
  const canAdd = limit !== 1 && !adding && (limit === undefined || bindings.length < limit);
  const custom = !hotkeyBindingListsEqual(bindings, defaults);
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={[windowsType.body, { color: colors.text }]}>{title}</Text>
        {description ? <Text style={[windowsType.caption, { color: colors.textSecondary }]}>{description}</Text> : null}
        {conflicts.map((conflict) => <Text key={conflict} style={[windowsType.caption, { color: colors.critical }]}>{conflict}</Text>)}
      </View>
      <View style={styles.bindings}>
        {bindings.map((binding, index) => (
          <View key={binding} style={styles.actions}>
            <HotkeyCapture onCaptureChange={onCaptureChange} onChange={(value) => { if (value !== null) onChange(normalizeHotkeyBindings(bindings.map((other, at) => (at === index ? value : other)))); }} value={binding} />
            <Button accessibilityLabel={`Remove ${title} shortcut ${formatHotkey(binding)}`} icon={removeIcon} onPress={() => onChange(bindings.filter((_, other) => other !== index))} tooltip="Remove" variant="subtle" />
          </View>
        ))}
        {adding || empty ? (
          <View style={styles.actions}>
            <HotkeyCapture
              onCaptureChange={(capturing) => { onCaptureChange?.(capturing); if (!capturing) setAdding(false); }}
              onChange={(value) => { if (value !== null) onChange(normalizeHotkeyBindings([...bindings, value])); }}
              value={null}
            />
            {adding ? <Button label="Cancel" onPress={() => setAdding(false)} variant="subtle" /> : null}
          </View>
        ) : null}
        {custom || canAdd ? (
          <View style={styles.actions}>
            {custom ? <Button accessibilityLabel={`Restore ${title} default shortcut`} label="Reset" onPress={() => onChange(defaults)} variant="subtle" /> : null}
            {canAdd ? <Button accessibilityLabel={`Add ${title} shortcut`} label="Add shortcut" onPress={() => setAdding(true)} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function HotkeyBindingsSettingsContent<Id extends string>({ definitions, maxBindingsPerCommand, onCaptureChange, onChange, onResetAll, renderFooter, showTitle = true, values }: HotkeyBindingsSettingsPageProps<Id>) {
  const { colors } = useWindowsTheme();
  const conflicts = getHotkeyBindingConflicts(definitions, values);
  const titles = new Map(definitions.map(({ id, title }) => [id, title]));
  const rows = definitions.map((definition) => {
    const defaults = limitHotkeyBindings(getDefaultHotkeyBindings(definition), maxBindingsPerCommand);
    const bindings = limitHotkeyBindings(values[definition.id] ?? defaults, maxBindingsPerCommand);
    return {
      bindings, defaults, definition,
      conflicts: bindings.flatMap((binding) => {
        const others = (conflicts.get(bindingKey(binding)) ?? []).filter((id) => id !== definition.id).map((id) => titles.get(id));
        return others.length ? [`${formatHotkey(binding)} also triggers ${others.join(", ")}.`] : [];
      }),
    };
  });
  const resetAll = () => {
    if (onResetAll) onResetAll();
    else for (const { defaults, definition } of rows) onChange(definition.id, defaults);
  };
  return (
    <>
      <View style={styles.header}>
        {showTitle ? <Text accessibilityRole="header" style={[windowsType.subtitle, { color: colors.text }]}>Shortcuts</Text> : <View />}
        <Button disabled={rows.every(({ bindings, defaults }) => hotkeyBindingListsEqual(bindings, defaults))} label="Reset all" onPress={resetAll} />
      </View>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardStroke }]}>
        {rows.map((row, index) => (
          <View key={row.definition.id} style={index > 0 && { borderTopColor: colors.divider, borderTopWidth: 1 }}>
            <CommandRow {...row} limit={maxBindingsPerCommand} onCaptureChange={onCaptureChange} onChange={(next) => onChange(row.definition.id, next)} />
          </View>
        ))}
      </View>
      {renderFooter?.()}
    </>
  );
}

export function HotkeyBindingsSettingsPage<Id extends string>(props: HotkeyBindingsSettingsPageProps<Id>) {
  return <ScrollView contentContainerStyle={styles.page} style={styles.fill}><HotkeyBindingsSettingsContent {...props} /></ScrollView>;
}

const styles = StyleSheet.create({
  actions: { alignItems: "center", flexDirection: "row", gap: 4 },
  bindings: { alignItems: "flex-end", gap: 8 },
  capture: { minWidth: 160 },
  card: { borderRadius: windowsRadius.overlay, borderWidth: 1, overflow: "hidden" },
  fill: { flex: 1 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  page: { alignSelf: "center", maxWidth: 1000, padding: 24, width: "100%" },
  row: { alignItems: "center", flexDirection: "row", gap: 24, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
});
