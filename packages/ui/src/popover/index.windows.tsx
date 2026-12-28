import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { type Box, handlesKeys, Overlay, placeBeside, type Size, TabScope, useKeyboardReturn, useStableCallback, useWindowsTheme, windowsRadius } from "@legendapp/spark-windows-shell";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useControl } from "../control";
import type { PopoverProps } from "./index";
import { validatePopover } from "./validation";

export type * from "./index";
export const getPopoverAvailability = (): Availability => ({ available: true });

type SurfaceProps = Pick<PopoverProps, "anchorRect" | "content" | "edge" | "onClose"> & { anchor: RefObject<View | null>; dismissible: boolean };
function Surface({ anchor, anchorRect, content, dismissible, edge = "bottom", onClose }: SurfaceProps) {
  const { colors } = useWindowsTheme();
  const [space, setSpace] = useState<{ anchor: Box; area: Size }>();
  const [size, setSize] = useState<Size>();
  const place = space && size && placeBeside(space.anchor, size, space.area, edge);
  const all = useRef<View>(null), card = useRef<View>(null);
  const placed = place !== undefined;
  const keyboardReturn = useKeyboardReturn();
  useLayoutEffect(() => { if (placed) card.current?.focus(); }, [placed]);
  const { height, width, x = 0, y = 0 } = anchorRect ?? {};
  const measure = useStableCallback(() => {
    all.current?.measureInWindow((left, top, areaWidth, areaHeight) => anchor.current?.measureInWindow((anchorX, anchorY, anchorWidth, anchorHeight) => {
      setSpace({ anchor: { height: height ?? anchorHeight, width: width ?? anchorWidth, x: anchorX - left + x, y: anchorY - top + y }, area: { height: areaHeight, width: areaWidth } });
    }));
  });
  useLayoutEffect(measure, [height, measure, width, x, y]);
  return (
    <View onLayout={measure} pointerEvents="box-none" ref={all} style={StyleSheet.absoluteFill}>
      {dismissible ? <Pressable accessible={false} focusable={false} onPressIn={onClose} style={StyleSheet.absoluteFill} /> : null}
      <TabScope
        focusable
        onLayout={({ nativeEvent: { layout } }) => setSize((previous) => (previous?.height === layout.height && previous.width === layout.width ? previous : { height: layout.height, width: layout.width }))}
        ref={card}
        {...keyboardReturn}
        style={[styles.card, { backgroundColor: colors.flyout, borderColor: colors.surfaceStroke, left: place?.x ?? 0, opacity: place ? 1 : 0, top: place?.y ?? 0 }]}
        {...{ enableFocusRing: false }}
        {...handlesKeys(["Escape"], () => { if (dismissible) onClose?.(); })}
      >
        {content}
      </TabScope>
    </View>
  );
}

/** WinUI's Flyout, drawn over the window's content, so it stays inside the window. The nearest WindowProvider draws it, and its content only sees the contexts outside that. */
export function Popover({ anchorRect, behavior = "transient", children, content, edge, onClose, onError, ref, visible, ...props }: PopoverProps) {
  validatePopover({ anchorRect, behavior, edge, onClose, visible });
  const control = useControl({ onError, ref });
  const anchor = useRef<View>(null);
  const setAnchor = useCallback((view: View | null) => { anchor.current = view; control.ref(view); }, [control.ref]);
  return (
    <View {...props} collapsable={false} ref={setAnchor}>
      {children}
      {visible ? (
        <Overlay onError={control.error}>
          <Surface anchor={anchor} anchorRect={anchorRect} content={content} dismissible={behavior !== "applicationDefined"} edge={edge} onClose={() => { if (control.mounted()) onClose?.(); }} />
        </Overlay>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ card: { borderRadius: windowsRadius.overlay, borderWidth: 1, overflow: "hidden", position: "absolute" } });
