import { getAppContext } from "@legendapp/spark-desktop-app/src/api";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { findDialogWindow, getAppIcon, getShellAvailability, presentDialog } from "@legendapp/spark-windows-shell";
import { createElement } from "react";
import { Image } from "react-native";
import { AboutDialog, type AboutProps, MessageDialog, type MessageProps, PromptDialog, type PromptProps } from "./dialogs.windows";
import Native from "./NativeDesktopMessageDialog.ts";
import type { Spec } from "./NativeDesktopMessageDialog";

type DialogRequest = { windowId?: string } & (Omit<MessageProps, "onClose"> | Omit<PromptProps, "onClose">);
type AboutRequest = Partial<Omit<AboutProps, "icon" | "onClose">> & { iconPath?: string };

const noWindow = () => new SparkError("E_NOT_FOUND", "There is no window to show the dialog in");
let open = false;
/** Drawn in the window, because Windows' own message box is always light. That one is left for an app without a window that can draw. */
async function show(request: DialogRequest, args: string): Promise<string> {
  if (open) throw new SparkError("E_BUSY", "A message dialog is already open");
  open = true;
  try {
    const { windowId: wanted, ...options } = request;
    const windowId = findDialogWindow(wanted);
    if ("input" in options) {
      if (!windowId) throw noWindow();
      return JSON.stringify(await presentDialog(windowId, { button: -1, checked: false, value: "" }, close =>
        createElement(PromptDialog, { ...options, onClose: (button, value) => close({ button, checked: false, value }) })));
    }
    if (!windowId) return await Native!.call("show", args);
    return JSON.stringify(await presentDialog(windowId, { button: -1, checked: options.checkbox?.checked ?? false }, close =>
      createElement(MessageDialog, { ...options, onClose: (button, checked) => close({ button, checked }) })));
  } finally { open = false; }
}

let closeAbout: (() => void) | undefined;
/** Done once the panel shows. Another one takes its place. */
async function about({ iconPath, ...options }: AboutRequest) {
  const uri = iconPath && `file:///${encodeURI(iconPath.replaceAll("\\", "/")).replaceAll("#", "%23").replaceAll("?", "%3F")}`;
  if (uri) await Image.getSize(uri).catch(cause => { throw new SparkError("E_NOT_FOUND", "The About panel's icon does not exist or is not an image", { cause }); });
  const [app, icon] = await Promise.all([getAppContext(), uri || getAppIcon(128)]);
  const windowId = findDialogWindow();
  if (!windowId) throw noWindow();
  closeAbout?.();
  void presentDialog(windowId, undefined, close => {
    closeAbout = () => { closeAbout = undefined; close(undefined); };
    return createElement(AboutDialog, { name: app.name, version: app.version, ...options, icon, onClose: closeAbout });
  });
}

const dialog: Pick<Spec, "call"> = {
  async call(method, args) {
    if (method === "show") return show(JSON.parse(args), args);
    await about(JSON.parse(args));
    return "null";
  },
};
export default getShellAvailability().available ? dialog as Spec : null;
