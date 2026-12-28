import type { Availability } from "@legendapp/spark-desktop-app/src/contracts";

type List = typeof import("@legendapp/list/react-native");
let list: List | null | undefined;
/** Tables and sidebars draw their rows with it. It is an optional peer, since no other platform needs it for them. */
export function optionalList(): List | null {
  if (list === undefined) try { list = require("@legendapp/list/react-native") as List; } catch { list = null; }
  return list;
}
export const listAvailability = (): Availability => (optionalList() ? { available: true } : { available: false, reason: "missing-module" });
