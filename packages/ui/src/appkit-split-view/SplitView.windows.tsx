import { useWindowsColors } from "@legendapp/spark-windows-shell";
import { useMemo, useState } from "react";

import { useControl } from "../control";
import { SplitPanes } from "./SplitPanes";
import type { SplitViewProps } from "./SplitView";
import { paneSizing, validateSplit } from "./validation";

export type * from "./SplitView";

const thickDivider = 8;
/** The app stores the sizes from `onResize` and gives them back as `initialSize`. */
export function SplitView({ children, dividerStyle = "thin", onError, onResize, orientation = "horizontal", panes, ref, ...props }: SplitViewProps) {
  validateSplit({ children, dividerStyle, onResize, orientation, panes });
  useMemo(() => paneSizing(panes), [panes]);
  const control = useControl({ onError, ref });
  const colors = useWindowsColors();
  const [moved, setMoved] = useState<Readonly<Record<string, number>>>({});
  return (
    <SplitPanes
      {...props}
      dividerColor={dividerStyle === "thin" ? colors.divider : colors.window}
      dividerSize={dividerStyle === "thin" ? 1 : thickDivider}
      horizontal={orientation === "horizontal"}
      onMove={setMoved}
      onReset={() => setMoved({})}
      onSizes={onResize && ((sizes) => onResize(sizes))}
      panes={panes.map(({ content, id, initialSize, maxSize, minSize = 0 }) => ({ content, id, rule: { max: maxSize, min: minSize }, size: moved[id] ?? initialSize }))}
      proportional
      ref={control.ref}
    />
  );
}
