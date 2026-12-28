import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { callback, finite } from "../specialized";
import type { PopoverProps } from "./index";
export function validatePopover({ visible, onClose, edge = "bottom", behavior = "transient", anchorRect }: Pick<PopoverProps, "visible" | "onClose" | "edge" | "behavior" | "anchorRect">) {
  if (typeof visible !== "boolean" || !["bottom", "top", "leading", "trailing"].includes(edge) || !["transient", "semitransient", "applicationDefined"].includes(behavior)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid popover options");
  callback(onClose, "onClose");
  if (anchorRect !== undefined) {
    if (!anchorRect || typeof anchorRect !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Invalid popover anchorRect");
    finite(anchorRect.x, "anchorRect x", -Infinity); finite(anchorRect.y, "anchorRect y", -Infinity); finite(anchorRect.width, "anchorRect width"); finite(anchorRect.height, "anchorRect height");
  }
}
