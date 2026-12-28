import type { MenuWireItem } from "@legendapp/spark-desktop-app/src/contracts/menu";
/** What the native module gets for the menus of all owners, and what is left to do once it has them. */
export interface PublishedMenus { menus: readonly object[]; published?: () => Promise<void> }
export async function composeMenus(owners: ReadonlyMap<string, readonly MenuWireItem[]>): Promise<PublishedMenus> {
  return { menus: [...owners.values()].flat() };
}
