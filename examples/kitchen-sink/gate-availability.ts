import { Platform } from "react-native";
import { getControlAvailability } from "@legendapp/spark/ui";
import { getGlassAvailability } from "@legendapp/spark/ui/glass";
import { getFileCoordinationAvailability, getFileSystemAvailability, getFileScanAvailability, getBookmarkAvailability, getFullDiskAccessAvailability, getOpenWithAvailability, getFileIconAvailability, getThumbnailAvailability, getQuickLookAvailability, getExtendedAttributeAvailability, getQuarantineAvailability, getDiskSpaceAvailability } from "@legendapp/spark/files";
import { getRichClipboardAvailability } from "@legendapp/spark/clipboard";
import { getContextMenuAvailability } from "@legendapp/spark/context-menu";
import { getDisplayAvailability } from "@legendapp/spark/displays";
import { getDragDropAvailability } from "@legendapp/spark/drag-drop";
import { getGlobalShortcutAvailability } from "@legendapp/spark/global-shortcuts";
import { getNotificationAvailability } from "@legendapp/spark/notifications";
import { getPrintingAvailability } from "@legendapp/spark/printing";
import { getProcessAvailability } from "@legendapp/spark/processes";
import { getShortcutAvailability } from "@legendapp/spark/shortcuts";
import { getKeyboardAvailability } from "@legendapp/spark/shortcuts/keyboard";
import { getTrayAvailability } from "@legendapp/spark/tray";
import { getWindowAvailability } from "@legendapp/spark/windows";
import { getPopoverAvailability } from "@legendapp/spark/ui/popover";
import { getProgressIndicatorAvailability } from "@legendapp/spark/ui/progress";
import { getSearchAvailability } from "@legendapp/spark/ui/search";
import { getSheetAvailability } from "@legendapp/spark/ui/sheet";
import { getSidebarAvailability } from "@legendapp/spark/ui/sidebar";
import { getSplitViewAvailability } from "@legendapp/spark/ui/split-view";
import { getSwipeActionsAvailability } from "@legendapp/spark/ui/swipe";
import { getSFSymbolAvailability } from "@legendapp/spark/ui/symbol";
import { getTableAvailability } from "@legendapp/spark/ui/table";

export async function checkAvailability() {
  const capabilities = {
    getFileCoordinationAvailability, getFileSystemAvailability, getFileScanAvailability, getBookmarkAvailability, getFullDiskAccessAvailability, getOpenWithAvailability, getFileIconAvailability, getThumbnailAvailability, getQuickLookAvailability, getExtendedAttributeAvailability, getQuarantineAvailability, getDiskSpaceAvailability,
    getRichClipboardAvailability,
    getContextMenuAvailability,
    getDisplayAvailability,
    getDragDropAvailability,
    getGlobalShortcutAvailability,
    getNotificationAvailability,
    getPrintingAvailability,
    getProcessAvailability,
    getShortcutAvailability,
    getKeyboardAvailability,
    getTrayAvailability,
    getWindowAvailability,
    getPopoverAvailability,
    getProgressIndicatorAvailability,
    getSearchAvailability,
    getSheetAvailability,
    getSidebarAvailability,
    getSplitViewAvailability,
    getSwipeActionsAvailability,
    getSFSymbolAvailability,
    getTableAvailability,
  };
  const missing = Object.entries(capabilities).filter(([, read]) => !read().available).map(([name]) => name);
  for (const control of ["checkbox", "button", "text-input", "select", "segmented-control", "radio-group", "switch"] as const) {
    if (!getControlAvailability(control).available) missing.push(control);
  }
  if (missing.length) throw new Error(`Missing macOS capabilities: ${missing.join(", ")}`);
  const glass = getGlassAvailability();
  if (Number.parseInt(String(Platform.Version), 10) >= 26 ? !glass.available : glass.available || glass.reason !== "host-restriction")
    throw new Error(`Unexpected glass support on macOS ${Platform.Version}`);
}
