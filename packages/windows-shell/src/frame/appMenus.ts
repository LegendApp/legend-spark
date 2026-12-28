import { useSyncExternalStore } from "react";

import type { NativeMenuItem } from "../native/shell";

/** The app's menus, for the title bars that Spark draws. `/menus` publishes them. */
export interface AppMenus { items: readonly NativeMenuItem[]; choose: (key: string, windowId: string) => void }

let menus: AppMenus = { choose() {}, items: [] };
const listeners = new Set<() => void>();
export function publishAppMenus(next: AppMenus) {
  menus = next;
  for (const listener of [...listeners]) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useAppMenus = () => useSyncExternalStore(subscribe, () => menus);
