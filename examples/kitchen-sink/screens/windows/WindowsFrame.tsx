import { openWindow, setWindowOptions } from "@legendapp/spark/windows";
import { addWindowsWindowListener, focusToolbarSearch, setToolbarItemText, type AsyncRegistration, type WindowsToolbarItem, type WindowsWindowOptions } from "@legendapp/spark/windows/windows";
import { useRef, useState } from "react";
import { Button } from "../../Controls";
import { Panel, Status, errorText } from "../../Panel";

const FRAMED = "windows-frame-child";
const toolbar = (view: string): readonly WindowsToolbarItem[] => [
  { type: "button", id: "back", label: "Back", tooltip: "Back", symbol: "chevron.left", placement: "leading" },
  { type: "segmented", id: "view", label: "View", value: view, segments: [{ value: "list", label: "List" }, { value: "grid", label: "Grid" }] },
  { type: "menu", id: "more", label: "More", symbol: "ellipsis", items: [{ type: "action", id: "rename", label: "Rename…" }, { type: "separator" }, { type: "checkbox", id: "hidden", label: "Show hidden files", checked: true }] },
  { type: "label", id: "count", text: "12 items" },
  { type: "progress", id: "sync", label: "Sync", value: 0.4, width: 80 },
  { type: "search", id: "search", label: "Search", placeholder: "Search", width: 200 },
];
const options: WindowsWindowOptions = {
  titleBar: { subtitle: "Drawn by Spark", controls: [{ id: "sidebar", label: "Sidebar", symbol: "sidebar.left", placement: "left" }, { id: "settings", label: "Settings", symbol: "gearshape", placement: "right" }] },
  toolbar: { items: toolbar("list") },
};

/** A window whose title bar, menus and toolbar Spark draws. Only Windows has these options. */
export function WindowsFrame() {
  const [status, setStatus] = useState("Open the window, then use its title bar and toolbar.");
  const listener = useRef<AsyncRegistration>(undefined);
  const run = (label: string, operation: () => Promise<unknown>) => { operation().then(() => setStatus(label), error => setStatus(errorText(error))); };
  return <Panel title="Title bar and toolbar">
    <Status testID="windows-frame-status">{status}</Status>
    <Button testID="windows-frame-open" onPress={() => run("Opened", async () => {
      await openWindow({ id: FRAMED, component: "main", title: "Framed window", props: { windowId: FRAMED, windowProps: { message: "Spark draws the title bar, the menus and the toolbar." } }, size: { width: 1100, height: 420 }, windows: options });
      await listener.current?.remove();
      listener.current = await addWindowsWindowListener(FRAMED, event => {
        const { type, windowId: _, ...details } = event;
        setStatus(`${type}: ${JSON.stringify(details)}`);
        if (event.type === "toolbarSelectionChanged") run(`View: ${event.value}`, () => setWindowOptions(FRAMED, { windows: { toolbar: { items: toolbar(event.value) } } }));
      });
    })}>Open framed window</Button>
    <Button testID="windows-frame-search" onPress={() => run("Search has the keyboard", () => focusToolbarSearch(FRAMED, "search", { value: "notes" }))}>Search for “notes”</Button>
    <Button testID="windows-frame-label" onPress={() => run("Changed the label", () => setToolbarItemText(FRAMED, "count", "3 items"))}>Change the label</Button>
    <Button testID="windows-frame-menus" onPress={() => run("Hid the menus", () => setWindowOptions(FRAMED, { windows: { menuBar: false } }))}>Hide the menus</Button>
    <Button testID="windows-frame-backdrop" onPress={() => run("Turned Mica off", () => setWindowOptions(FRAMED, { windows: { backdrop: "none" } }))}>Turn Mica off</Button>
  </Panel>;
}
