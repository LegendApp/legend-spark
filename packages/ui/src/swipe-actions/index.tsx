import { View, type NativeSyntheticEvent } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { useControl } from "../control";
import { macosViewAvailability, type SpecializedViewProps } from "../specialized";
import NativeSwipeActions from "./SwipeActionsNativeComponent";
import { actionsJson } from "./validation";
/** `dismisses` slides the row away on commit; remove or remount the row to recover after failure/undo. */
export interface SwipeAction { id: string; title: string; symbol: string; color: string; dismisses?: boolean }
export interface SwipeActionsProps extends SpecializedViewProps {
  /** Revealed by swiping right; the first action is outermost and runs on a full swipe. */
  leadingActions?: readonly SwipeAction[];
  /** Revealed by swiping left; the first action is outermost and runs on a full swipe. */
  trailingActions?: readonly SwipeAction[];
  onAction: (id: string) => void;
}
export function getSwipeActionsAvailability() { return macosViewAvailability("SwipeActions"); }
/** Native trackpad swipe actions. In recycling lists, key this view by the logical row ID. */
export function SwipeActions({ leadingActions = [], trailingActions = [], onAction, ref, onError, ...props }: SwipeActionsProps) {
  if (typeof onAction !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected swipe action callback");
  const ids = new Set<string>(), leading = actionsJson(leadingActions, ids), trailing = actionsJson(trailingActions, ids);
  const control = useControl({ ref, onError }, getSwipeActionsAvailability());
  function action(event: NativeSyntheticEvent<{ actionId: string }>) {
    if (!control.active()) return;
    const id = event?.nativeEvent?.actionId;
    if (typeof id !== "string" || !ids.has(id)) { control.error(new SparkError("E_INVALID_DATA", "Invalid swipe action")); return; }
    onAction(id);
  }
  if (control.failed) return <View {...props} ref={control.ref} />;
  return <NativeSwipeActions {...props} ref={control.ref} leadingActionsJson={leading} trailingActionsJson={trailing} onSwipeAction={action} />;
}
