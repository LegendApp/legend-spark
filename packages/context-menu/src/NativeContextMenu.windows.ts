import type { MenuWireItem } from "@legendapp/spark-desktop-app/src/contracts/menu";
import { getShellAvailability, isWindowDark, showMenu } from "@legendapp/spark-windows-shell";
import type { Spec } from "./NativeContextMenu";

/** The desktop bridge's contract as a WinUI menu, which may reach outside the window. Another one takes the place of the open one. */
const menu: Pick<Spec, "showMenu"> = {
  async showMenu(itemsJson, locationJson) {
    const items = JSON.parse(itemsJson) as MenuWireItem[];
    const { windowId, x, y } = JSON.parse(locationJson) as { windowId: string; x: number; y: number };
    if (items.every(item => item.separator)) return "";
    const result = await showMenu({
      dark: isWindowDark(windowId), windowId, x, y,
      items: items.map(({ checked, enabled = true, id, separator, title }, index) => separator
        ? { enabled: false, key: `separator:${index}`, label: "", type: "separator" }
        : { checked, enabled, key: id!, label: title!, type: checked === undefined ? "action" : "checkbox" }),
    });
    return "key" in result ? result.key : "";
  },
};
export default getShellAvailability().available ? menu as Spec : null;
