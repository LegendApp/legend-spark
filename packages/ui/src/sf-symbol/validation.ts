import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { finite, identifier } from "../specialized";
import type { SFSymbolProps } from "./index";
export function validateSymbol({ name, scale = "medium", size = 24, yOffset = 0 }: SFSymbolProps) {
  identifier(name, "symbol name"); finite(size, "symbol size", 1); finite(yOffset, "symbol offset", -Infinity);
  if (!["small", "medium", "large"].includes(scale)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid symbol scale");
}
