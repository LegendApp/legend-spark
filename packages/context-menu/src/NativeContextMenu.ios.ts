import { ActionSheetIOS } from "react-native";
import type { MenuWireItem } from "@legendapp/spark-desktop-app/src/contracts/menu";
import type { Spec } from "./NativeContextMenu";

/** The desktop bridge's contract as an action sheet. UIKit places the sheet, so the menu position has no effect. */
const menu: Pick<Spec, "showMenu"> = {
  showMenu: itemsJson => new Promise(resolve => {
    const items = (JSON.parse(itemsJson) as MenuWireItem[]).filter(item => !item.separator && !item.hidden);
    if (!items.length) { resolve(""); return; }
    ActionSheetIOS.showActionSheetWithOptions({
      options: [...items.map(item => `${item.checked ? "✓ " : ""}${item.title}`), "Cancel"],
      cancelButtonIndex: items.length,
      destructiveButtonIndex: items.flatMap((item, index) => item.destructive ? [index] : []),
      disabledButtonIndices: items.flatMap((item, index) => item.enabled === false ? [index] : []),
    }, index => resolve(items[index]?.id ?? ""));
  }),
};
export default menu as Spec;
