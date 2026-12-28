import { arrowSteps, handlesKeys, useRefValue, useStableCallback } from "@legendapp/spark-windows-shell";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { type ColorValue, type LayoutChangeEvent, PanResponder, type StyleProp, StyleSheet, View, type ViewProps, type ViewStyle } from "react-native";

import { HideablePane } from "./HideablePane";
import { fitPanes, moveDivider, type PaneRule, scalePanes } from "./panes";

export interface SplitPane {
  id: string;
  content: ReactNode;
  rule: PaneRule;
  size?: number;
  collapsed?: boolean;
  /** Dragging the pane's edge past half its minimum hides it, and Enter on the divider hides or shows it. */
  onCollapsedChange?: (collapsed: boolean) => void;
  style?: StyleProp<ViewStyle>;
}
export interface SplitPanesProps extends Omit<ViewProps, "children"> {
  panes: readonly SplitPane[];
  horizontal: boolean;
  dividerColor?: ColorValue;
  dividerSize?: number;
  /** The panes keep their proportions when the space changes. Otherwise the flexible pane takes the difference. */
  proportional?: boolean;
  /** The user moved a divider. */
  onMove: (sizes: Readonly<Record<string, number>>) => void;
  onReset?: (id: string) => void;
  /** Collapsed panes are 0. */
  onSizes?: (sizes: readonly number[], length: number, breadth: number) => void;
  ref?: Ref<View>;
}

const hitSize = 9;
const keyStep = 16;
const doublePressTime = 500;
interface DividerProps { horizontal: boolean; label: string; offset: number; onMove: (distance: number, start: boolean) => void; onStep: (distance: number) => void; onToggle?: () => void; onReset: () => void }
function Divider({ horizontal, label, offset, onMove, onReset, onStep, onToggle }: DividerProps) {
  const move = useStableCallback(onMove);
  const reset = useStableCallback(onReset);
  const [responder] = useState(() => {
    let pressed = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { move(0, true); },
      onPanResponderMove: (_event, { dx, dy }) => { move(horizontal ? dx : dy, false); },
      onPanResponderRelease: (_event, { dx, dy }) => {
        const now = Date.now();
        if (dx || dy) pressed = 0;
        else if (now - pressed < doublePressTime) { pressed = 0; reset(); }
        else pressed = now;
      },
      onPanResponderTerminationRequest: () => false,
    });
  });
  const cursor = { cursor: horizontal ? "ew-resize" : "ns-resize" } as unknown as ViewStyle;
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessible
      focusable
      style={[styles.divider, cursor, horizontal ? { bottom: 0, left: offset, top: 0, width: hitSize } : { height: hitSize, left: 0, right: 0, top: offset }]}
      {...responder.panHandlers}
      {...handlesKeys([...(horizontal ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"]), ...(onToggle ? ["Enter"] : [])], (key) => { if (key === "Enter") onToggle?.(); else onStep(arrowSteps[key] * keyStep); })}
    />
  );
}

/** Panes beside each other with dividers the pointer or the arrow keys move. */
export function SplitPanes({ dividerColor, dividerSize = 1, horizontal, onLayout, onMove, onReset, onSizes, panes, proportional = false, style, ...props }: SplitPanesProps) {
  const [frame, setFrame] = useState<{ width: number; height: number }>();
  const measured = ({ nativeEvent: { layout: { height, width } } }: LayoutChangeEvent) => setFrame((previous) => (previous?.height === height && previous.width === width ? previous : { height, width }));
  const length = frame && (horizontal ? frame.width : frame.height);
  const breadth = frame ? (horizontal ? frame.height : frame.width) : 0;
  const shown = panes.filter(({ collapsed }) => !collapsed).length;
  const rules = panes.map(({ collapsed, rule }): PaneRule => (collapsed ? { max: 0, min: 0 } : rule));
  const available = length === undefined ? undefined : Math.max(0, length - Math.max(0, shown - 1) * dividerSize);

  let sizes: readonly number[] | undefined;
  if (available !== undefined) {
    const known = panes.reduce((total, { collapsed, size = 0 }) => total + (collapsed ? 0 : size), 0);
    const open = panes.filter(({ collapsed, size }) => !collapsed && size === undefined).length;
    const wanted = panes.map(({ collapsed, size }) => (collapsed ? 0 : size ?? Math.max(0, available - known) / open));
    sizes = (proportional ? scalePanes : fitPanes)(available, wanted, rules);
  }
  const report = useRefValue(onSizes);
  const signature = sizes && JSON.stringify([sizes, length, breadth]);
  useEffect(() => {
    if (!signature) return;
    const [reported, total, across] = JSON.parse(signature) as [number[], number, number];
    if (total > 0 && across > 0) report.current?.(reported, total, across);
  }, [report, signature]);

  const move = (from: readonly number[], index: number, distance: number) => {
    const moved = moveDivider(from, panes.map(({ rule }) => rule), index, distance);
    onMove(Object.fromEntries(panes.flatMap(({ id, rule }, pane) => (proportional || (!rule.flexible && (pane === index || pane === index + 1)) ? [[id, moved[pane]]] : []))));
  };
  const start = useRef<readonly number[]>([]);
  const drag = (from: readonly number[], index: number, distance: number) => {
    // A collapsible pane is at an end, so a divider has at most one beside it.
    const side = panes[index].onCollapsedChange ? index : panes[index + 1].onCollapsedChange ? index + 1 : undefined;
    if (side !== undefined) {
      const { collapsed = false, onCollapsedChange, rule: { min } } = panes[side];
      const collapse = from[side] + (side === index ? distance : -distance) < min / 2;
      if (collapse !== collapsed) onCollapsedChange!(collapse);
      if (collapse) return;
    }
    move(from, index, distance);
  };

  const paneStyle = (index: number): ViewStyle => {
    const { collapsed, rule, size } = panes[index];
    if (collapsed) return {};
    if (!sizes) return proportional || rule.flexible ? { flexBasis: 0, flexGrow: proportional ? size ?? 1 : 1 } : horizontal ? { width: size ?? rule.min } : { height: size ?? rule.min };
    // The flexible pane follows the window without waiting for a measurement.
    return rule.flexible && !proportional ? styles.flexible : horizontal ? { width: sizes[index] } : { height: sizes[index] };
  };
  let position = 0;
  const dividers = sizes && panes.slice(0, -1).map((pane, index) => {
    const next = panes[index + 1];
    const line = !pane.collapsed && !next.collapsed;
    position += sizes[index];
    const center = position + (line ? dividerSize / 2 : 0);
    if (line) position += dividerSize;
    const side = pane.onCollapsedChange ? pane : next.onCollapsedChange ? next : undefined;
    if (!line && !side) return null;
    return (
      <Divider
        horizontal={horizontal}
        key={pane.id}
        // Some apps build IDs that only code can read.
        label={/^[\w -]+$/.test(pane.id) ? `Resize ${pane.id}` : "Resize panes"}
        offset={Math.min(length! - hitSize, Math.max(0, center - hitSize / 2))}
        onMove={(distance, starts) => { if (starts) start.current = sizes; else drag(start.current, index, distance); }}
        onReset={() => { for (const { id, rule } of [pane, next]) if (!rule.flexible) onReset?.(id); }}
        // The arrow keys stop at the minimum. Only Enter hides a pane.
        onStep={(distance) => { if (line) move(sizes, index, distance); }}
        onToggle={side && (() => side.onCollapsedChange!(!side.collapsed))}
      />
    );
  });

  return (
    <View {...props} onLayout={(event) => { measured(event); onLayout?.(event); }} style={[{ flexDirection: horizontal ? "row" : "column" }, style]}>
      {panes.flatMap((pane, index) => {
        const lineBefore = !pane.collapsed && panes.slice(0, index).some(({ collapsed }) => !collapsed);
        return [
          lineBefore ? <View key={`line:${pane.id}`} style={[{ backgroundColor: dividerColor }, horizontal ? { width: dividerSize } : { height: dividerSize }]} /> : null,
          <HideablePane hidden={!!pane.collapsed} key={pane.id} style={[styles.pane, pane.style, paneStyle(index)]}>{pane.content}</HideablePane>,
        ];
      })}
      {dividers}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { position: "absolute", zIndex: 1 },
  flexible: { flex: 1 },
  pane: { minHeight: 0, minWidth: 0, overflow: "hidden" },
});
