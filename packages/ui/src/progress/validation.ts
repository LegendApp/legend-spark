import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { finite } from "../specialized";
import type { ProgressIndicatorProps } from "./index";
export function validateProgress({ variant = "bar", value, size = "regular" }: ProgressIndicatorProps) {
  if (!["bar", "spinner"].includes(variant) || !["regular", "small", "mini"].includes(size) || (variant === "bar" && size === "mini")) throw new SparkError("E_INVALID_ARGUMENT", "Invalid progress indicator options");
  if (value !== undefined && value !== null) finite(value, "progress value", 0, 1);
}
