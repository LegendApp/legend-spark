import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { handlesKeys, Overlay, TabScope, useKeyboardReturn, useWindowsTheme, windowsRadius } from "@legendapp/spark-windows-shell";
import { type ReactNode, useEffect, useRef } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";

import { type MeasureTarget, useControl } from "../control";
import { callback } from "../specialized";
import type { SheetProps } from "./index";

export type * from "./index";
export const getSheetAvailability = (): Availability => ({ available: true });

/** Windows has no sheets, so this is a dialog over the dimmed window. The nearest WindowProvider draws it, and its content only sees the contexts outside that. */
export function Sheet({ children, onCancel, onError, ref, visible, ...props }: SheetProps) {
  if (typeof visible !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "Invalid sheet visibility");
  callback(onCancel, "onCancel");
  const control = useControl({ onError, ref });
  return visible ? <Overlay modal onError={control.error}><Card {...props} cardRef={control.ref} onCancel={() => { if (control.mounted()) onCancel?.(); }}>{children}</Card></Overlay> : null;
}
function Card({ cardRef, children, onCancel, style, ...props }: ViewProps & { cardRef: (view: MeasureTarget) => void; children: ReactNode; onCancel: () => void }) {
  const { colors } = useWindowsTheme();
  const scope = useRef<View>(null);
  const keyboardReturn = useKeyboardReturn();
  useEffect(() => { scope.current?.focus(); }, []);
  return (
    <View accessibilityViewIsModal {...keyboardReturn} style={[StyleSheet.absoluteFill, styles.smoke, { backgroundColor: colors.smoke }]} {...handlesKeys(["Escape"], onCancel)}>
      <TabScope focusable ref={scope} {...{ enableFocusRing: false }}>
        <View {...props} ref={cardRef} style={[styles.card, { backgroundColor: colors.flyout, borderColor: colors.surfaceStroke }, style]}>{children}</View>
      </TabScope>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: windowsRadius.overlay, borderWidth: 1, overflow: "hidden" },
  smoke: { alignItems: "center", justifyContent: "center", padding: 24 },
});
