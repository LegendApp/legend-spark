import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, handlesKeys } from "./controls/controls";
import { holdKeys } from "./core/keyFocus";
import { windowsRadius, windowsType } from "./core/theme";
import { useStableCallback } from "./hooks";
import { layersOf, useLayers } from "./layers";
import { findUsableWindow } from "./native/shell";
import TabScope from "./native/SparkTabScopeNativeComponent";
import { useShellWindowId, useWindowsTheme } from "./theme";
import { useKeyboardReturn } from "./useKeyboardReturn";

const noSurface = () => new SparkError("E_UNAVAILABLE", "Nothing in this window can draw a dialog or popover. Put its content in a WindowProvider.");

/** Draws `children` over the whole window. The `WindowProvider` around the caller renders them, so they only see the contexts outside that. */
export function Overlay({ children, modal = false, onError = console.error }: { children: ReactNode; modal?: boolean; onError?: (error: SparkError) => void }) {
  const key = useId(), layers = useLayers();
  useLayoutEffect(() => { layers?.add({ key, modal, node: children }); });
  useEffect(() => () => layers?.remove(key), [key, layers]);
  const report = useStableCallback(onError);
  useEffect(() => { if (!layers) report(noSurface()); }, [layers, report]);
  return null;
}

export interface DialogButton { label: string; onPress: () => void; disabled?: boolean; /** Enter chooses it. */ accent?: boolean }
export interface DialogProps {
  title?: string;
  /** What Narrator calls it. Defaults to `title`. */
  accessibilityLabel?: string;
  children?: ReactNode;
  /** In the order they show. Up to three share a row. */
  buttons?: readonly DialogButton[];
  onCancel: () => void;
  width?: number;
}
/** WinUI's ContentDialog: a card over a dimmed window that keeps the keyboard, so no shortcut or menu works. Escape cancels. */
export function Dialog({ title, accessibilityLabel = title, buttons = [], children, onCancel, width = 448 }: DialogProps) {
  const { colors } = useWindowsTheme();
  const windowId = useShellWindowId();
  const card = useRef<View>(null), accent = useRef<View>(null);
  const keyboardReturn = useKeyboardReturn();
  useEffect(() => { (accent.current ?? card.current)?.focus(); }, []);
  useEffect(() => holdKeys(windowId), [windowId]);
  const stacked = buttons.length > 3;
  return (
    <View accessibilityViewIsModal {...keyboardReturn} style={[StyleSheet.absoluteFill, styles.smoke, { backgroundColor: colors.smoke }]} {...handlesKeys(["Escape"], onCancel)}>
      <TabScope accessibilityLabel={accessibilityLabel} focusable ref={card} style={[styles.card, { backgroundColor: colors.flyout, borderColor: colors.surfaceStroke, maxWidth: width }]} {...{ enableFocusRing: false }}>
        <ScrollView contentContainerStyle={styles.body} style={[styles.scroll, { backgroundColor: colors.content }]}>
          {title ? <Text accessibilityRole="header" style={[windowsType.subtitle, { color: colors.text }]}>{title}</Text> : null}
          {children}
        </ScrollView>
        {buttons.length ? (
          <View style={[styles.buttons, stacked && styles.stacked, { borderTopColor: colors.divider }]}>
            {buttons.map(({ accent: isAccent, disabled, label, onPress }, index) => (
              <Button
                disabled={disabled} key={index} label={label} onPress={onPress}
                ref={isAccent ? accent : undefined}
                style={!stacked && styles.button} variant={isAccent ? "accent" : "standard"}
              />
            ))}
          </View>
        ) : null}
      </TabScope>
    </View>
  );
}

/** Where `presentDialog` can show a dialog now: in the given window, or without one in the front window. */
export function findDialogWindow(windowId?: string): string | undefined {
  const found = findUsableWindow(windowId);
  return found && layersOf(found) ? found : undefined;
}

let sequence = 0;
/** Opens a dialog from code. `render` gets the function that closes it with a result. Closing the window gives `canceled`. */
export function presentDialog<Result>(windowId: string, canceled: Result, render: (close: (result: Result) => void) => ReactNode): Promise<Result> {
  const key = `dialog-${++sequence}`;
  const layers = layersOf(windowId);
  if (!layers) return Promise.reject(noSurface());
  return new Promise((resolve) => {
    const close = (result: Result) => { layers.remove(key); stopWaiting(); resolve(result); };
    const stopWaiting = layers.onRemoved(() => close(canceled));
    layers.add({ key, modal: true, node: render(close) });
  });
}

const styles = StyleSheet.create({
  body: { gap: 12, padding: 24 },
  button: { flex: 1 },
  buttons: { borderTopWidth: 1, flexDirection: "row", gap: 8, padding: 24 },
  card: { borderRadius: windowsRadius.overlay, borderWidth: 1, flexShrink: 1, minWidth: 320, overflow: "hidden", width: "100%" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  smoke: { alignItems: "center", justifyContent: "center", padding: 24 },
  stacked: { alignItems: "stretch", flexDirection: "column" },
});
