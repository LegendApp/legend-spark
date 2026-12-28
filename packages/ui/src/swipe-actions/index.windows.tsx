import { nativeError, SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { Press, showMenu, symbolDrawing, useShellWindowId, useWindowsTheme } from "@legendapp/spark-windows-shell";
import type { GestureResponderEvent } from "react-native";

import { useControl } from "../control";
import type { SwipeAction, SwipeActionsProps } from "./index";
import { actionsJson } from "./validation";

export type * from "./index";
export const getSwipeActionsAvailability = (): Availability => ({ available: true });

function menuItem({ id, symbol, title }: SwipeAction) {
  const drawing = symbolDrawing(symbol);
  return { enabled: true, icon: typeof drawing === "number" ? String.fromCharCode(drawing) : undefined, key: id, label: title, type: "action" as const };
}
/** Rows do not swipe with a mouse or a Windows touchpad, so a right-click offers the same actions. */
export function SwipeActions({ children, leadingActions = [], onAction, onError, ref, trailingActions = [], ...props }: SwipeActionsProps) {
  if (typeof onAction !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected swipe action callback");
  const ids = new Set<string>(); actionsJson(leadingActions, ids); actionsJson(trailingActions, ids);
  const control = useControl({ onError, ref });
  const { dark } = useWindowsTheme();
  const windowId = useShellWindowId();
  const show = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    showMenu({ dark, items: [...leadingActions, ...trailingActions].map(menuItem), windowId, x: pageX, y: pageY })
      .then((result) => { if ("key" in result && control.active()) onAction(result.key); }).catch((cause) => control.error(nativeError(cause)));
  };
  return <Press {...props} accessible={false} focusable={false} onContextMenu={ids.size ? show : undefined} ref={control.ref}>{children}</Press>;
}
