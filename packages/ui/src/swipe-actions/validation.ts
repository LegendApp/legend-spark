import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { identifier } from "../specialized";
import type { SwipeAction } from "./index";
const hexColor = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
export function actionsJson(actions: readonly SwipeAction[], ids: Set<string>) {
  if (!Array.isArray(actions)) throw new SparkError("E_INVALID_ARGUMENT", "Swipe actions must be arrays");
  for (const action of actions) {
    identifier(action?.id, "swipe action ID"); identifier(action.title, "swipe action title"); identifier(action.symbol, "swipe action symbol");
    if (typeof action.color !== "string" || !hexColor.test(action.color)) throw new SparkError("E_INVALID_ARGUMENT", "Swipe action colors are #RRGGBB or #RRGGBBAA");
    if (action.dismisses !== undefined && typeof action.dismisses !== "boolean") throw new SparkError("E_INVALID_ARGUMENT", "Invalid swipe action dismisses");
    if (ids.has(action.id)) throw new SparkError("E_INVALID_ARGUMENT", "Duplicate swipe action ID");
    ids.add(action.id);
  }
  return JSON.stringify(actions.map(({ id, title, symbol, color, dismisses = false }) => ({ id, title, symbol, color, dismisses })));
}
