import { cn } from "@legendapp/spark-ui/src/classnames";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { bindingKey, formatHotkey, getDefaultHotkeyBindings, getHotkeyBindingConflicts, hotkeyBindingListsEqual, limitHotkeyBindings, normalizeHotkeyBindings } from "./bindings";
import { useHotkeyCapture, type HotkeyBindingsSettingsPageProps, type HotkeyCaptureProps } from "./capture";

export function HotkeyCapture(props: HotkeyCaptureProps) {
  const { className, disabled = false, value } = props;
  const { blur, isCapturing, label, start } = useHotkeyCapture(props);
  return <Pressable accessibilityRole="button" className={cn("min-h-8 min-w-44 justify-center rounded-md border border-border-primary bg-background-primary px-3 py-1.5", isCapturing && "border-accent-primary", disabled && "opacity-60", className)} disabled={disabled} focusable onBlur={blur} onPressIn={start} onPress={() => { if (!isCapturing) start(); }}>
    <View className="flex-row items-center"><Text className={cn("text-sm text-text-primary", !value && !isCapturing && "text-text-tertiary")}>{label}</Text></View>
  </Pressable>;
}
export function HotkeyBindingsSettingsContent<HotkeyId extends string>({
  definitions,
  maxBindingsPerCommand,
  onCaptureChange,
  onChange,
  onResetAll,
  renderFooter,
  showTitle = true,
  values,
}: HotkeyBindingsSettingsPageProps<HotkeyId>) {
  const [addingBindingForId, setAddingBindingForId] = useState<HotkeyId | null>(null);
  const conflicts = getHotkeyBindingConflicts(definitions, values);
  const titles = new Map(definitions.map((definition) => [definition.id, definition.title]));
  const hasCustomBindings = definitions.some((definition) => {
    const bindings = limitHotkeyBindings(values[definition.id] ?? [], maxBindingsPerCommand);
    const defaultBindings = limitHotkeyBindings(getDefaultHotkeyBindings(definition), maxBindingsPerCommand);
    return !hotkeyBindingListsEqual(bindings, defaultBindings);
  });
  const usesSingleBinding = maxBindingsPerCommand === 1;

  const resetAll = () => {
    setAddingBindingForId(null);
    if (onResetAll) {
      onResetAll();
    } else {
      for (const definition of definitions) {
        onChange(definition.id, getDefaultHotkeyBindings(definition));
      }
    }
  };

  return (
    <>
      <View className="flex-col gap-6">
        <View className={cn("flex-row items-center gap-4", showTitle ? "justify-between" : "justify-end")}>
          {showTitle ? (
            <Text className="text-xl font-semibold text-text-primary leading-tight">Hotkeys</Text>
          ) : null}
            <Pressable
              accessibilityRole="button"
              className={cn(
                "rounded-md border border-border-primary bg-background-primary px-3 py-1.5",
                !hasCustomBindings && "opacity-50",
              )}
              disabled={!hasCustomBindings}
              onPress={resetAll}
            >
              <Text className="text-sm text-text-primary">Reset All</Text>
            </Pressable>
        </View>
        <View className="overflow-hidden rounded-xl border border-border-primary bg-background-secondary/20">
          {definitions.map((definition, definitionIndex) => {
            const bindings = limitHotkeyBindings(
              values[definition.id] ?? getDefaultHotkeyBindings(definition),
              maxBindingsPerCommand,
            );
            const defaultBindings = limitHotkeyBindings(
              getDefaultHotkeyBindings(definition),
              maxBindingsPerCommand,
            );
            const isCustom = !hotkeyBindingListsEqual(bindings, defaultBindings);
            const binding = bindings[0] ?? null;
            const canAddBinding = maxBindingsPerCommand === undefined ||
              bindings.length < maxBindingsPerCommand;
            return (
              <View key={definition.id}>
                {definitionIndex > 0 ? <View className="bg-border-primary" style={styles.rowSeparator} /> : null}
                <View className="flex-row items-start justify-between gap-6 px-4 py-3.5">
                  <View className="min-w-0 flex-1 flex-col gap-1 pr-6" style={styles.rowText}>
                    <Text className="font-semibold text-text-primary leading-tight" style={styles.rowTitle}>
                      {definition.title}
                    </Text>
                    {definition.description ? (
                      <Text className="leading-relaxed text-text-secondary" style={styles.rowDescription}>
                        {definition.description}
                      </Text>
                    ) : null}
                    {bindings.map((binding) => {
                      const conflictIds = conflicts.get(bindingKey(binding)) ?? [];
                      const conflictingTitles = conflictIds
                        .filter((id) => id !== definition.id)
                        .map((id) => titles.get(id))
                        .filter((title): title is string => Boolean(title));
                      return conflictingTitles.length > 0 ? (
                        <Text key={`conflict-${binding}`} className="text-xs text-danger">
                          {formatHotkey(binding)} also triggers {conflictingTitles.join(", ")}.
                        </Text>
                      ) : null;
                    })}
                  </View>
                  <View className="max-w-full flex-shrink flex-col items-end gap-2" style={styles.rowControl}>
                    {usesSingleBinding ? (
                      <View className="flex-row items-center gap-2">
                        <HotkeyCapture
                          onCaptureChange={onCaptureChange}
                          onChange={(value) => {
                            if (value !== null) {
                              onChange(definition.id, [value]);
                            }
                          }}
                          value={binding}
                        />
                        {binding !== null ? (
                          <Pressable
                            accessibilityLabel={`Clear ${definition.title} shortcut ${formatHotkey(binding)}`}
                            accessibilityRole="button"
                            className="rounded-md px-2 py-1.5 hover:bg-background-primary"
                            onPress={() => onChange(definition.id, [])}
                          >
                            <Text className="text-sm text-text-secondary">Remove</Text>
                          </Pressable>
                        ) : isCustom ? (
                          <Pressable
                            accessibilityLabel={`Restore ${definition.title} default shortcut`}
                            accessibilityRole="button"
                            className="rounded-md px-2 py-1.5 hover:bg-background-primary"
                            onPress={() => onChange(definition.id, defaultBindings)}
                          >
                            <Text className="text-sm text-text-secondary">Reset</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : bindings.map((binding, bindingIndex) => (
                      <View key={`${binding}-${bindingIndex}`} className="flex-row items-center gap-2">
                        <HotkeyCapture
                          onCaptureChange={onCaptureChange}
                          onChange={(value) => {
                            if (value !== null) {
                              const next = [...bindings];
                              next[bindingIndex] = value;
                              onChange(definition.id, normalizeHotkeyBindings(next));
                            }
                          }}
                          value={binding}
                        />
                        <Pressable
                          accessibilityLabel={`Remove ${definition.title} shortcut ${formatHotkey(binding)}`}
                          accessibilityRole="button"
                          className="rounded-md px-2 py-1.5 hover:bg-background-primary"
                          onPress={() => onChange(
                            definition.id,
                            bindings.filter((_, index) => index !== bindingIndex),
                          )}
                        >
                          <Text className="text-sm text-text-secondary">Remove</Text>
                        </Pressable>
                      </View>
                    ))}
                    {!usesSingleBinding && addingBindingForId === definition.id ? (
                      <View className="flex-row items-center gap-2">
                        <HotkeyCapture
                          onCaptureChange={(isCapturing) => {
                            onCaptureChange?.(isCapturing);
                            if (!isCapturing) {
                              setAddingBindingForId(null);
                            }
                          }}
                          onChange={(value) => {
                            if (value !== null) {
                              onChange(definition.id, normalizeHotkeyBindings([...bindings, value]));
                            }
                            setAddingBindingForId(null);
                          }}
                          value={null}
                        />
                        <Pressable
                          accessibilityRole="button"
                          className="rounded-md px-2 py-1.5 hover:bg-background-primary"
                          onPress={() => setAddingBindingForId(null)}
                        >
                          <Text className="text-sm text-text-secondary">Cancel</Text>
                        </Pressable>
                      </View>
                    ) : !usesSingleBinding ? (
                      <View className="flex-row items-center gap-3">
                        {isCustom ? (
                          <Pressable
                            accessibilityRole="button"
                            className="rounded-md px-2 py-1.5 hover:bg-background-primary"
                            onPress={() => onChange(definition.id, defaultBindings)}
                          >
                            <Text className="text-sm text-text-secondary">Reset</Text>
                          </Pressable>
                        ) : null}
                        {canAddBinding ? (
                          <Pressable
                            accessibilityRole="button"
                            className="rounded-md border border-border-primary bg-background-primary px-3 py-1.5"
                            onPress={() => setAddingBindingForId(definition.id)}
                          >
                            <Text className="text-sm text-text-primary">Add Shortcut</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      </View>
      {renderFooter?.()}
    </>
  );
}

export function HotkeyBindingsSettingsPage<HotkeyId extends string>(
  props: HotkeyBindingsSettingsPageProps<HotkeyId>,
) {
  return (
    <View className="flex-1 overflow-hidden" style={styles.page}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="flex flex-col"
        contentContainerStyle={styles.pageContent}
        horizontal={false}
      >
        <HotkeyBindingsSettingsContent {...props} />
      </ScrollView>
    </View>
  );
}


const styles = StyleSheet.create({
  page: {
    flex: 1,
    overflow: "hidden",
  },
  pageContent: {
    alignSelf: "center",
    flexDirection: "column",
    maxWidth: 896,
    paddingHorizontal: 24,
    paddingTop: 56,
    width: "100%",
  },
  rowControl: {
    flexShrink: 1,
    maxWidth: "100%",
  },
  rowText: {
    minWidth: 0,
  },
  rowDescription: {
    fontSize: 12,
  },
  rowTitle: {
    fontSize: 13,
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    opacity: 0.75,
  },
});
