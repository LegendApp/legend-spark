import { chromeOf, getShellAvailability, hasMica, prepareTitleBar } from "@legendapp/spark-windows-shell";
import { isInfo, windowCall, windowCommand } from "./transport";
import type { WindowUpdateOptions } from "./types";
import type { WindowFrame } from "./window-frame";

function update(id: string, { windows, ...options }: WindowUpdateOptions): WindowUpdateOptions {
  const store = chromeOf(id);
  if (!windows && !store.get()) return options;
  const { title, backgroundColor } = options;
  store.update({ ...windows, ...(title !== undefined && { title }), ...(backgroundColor !== undefined && { backgroundColor }) });
  const chrome = store.get()!;
  // The host paints its color over Mica.
  return chrome.backgroundColor === undefined ? options : { ...options, backgroundColor: hasMica(chrome) ? "#00000000" : chrome.backgroundColor };
}
export const windowFrame: WindowFrame | undefined = getShellAvailability().available ? {
  async open({ windows, show = true, ...options }, open) {
    const { id, title, backgroundColor } = options;
    if (!windows) {
      const info = await open({ show, ...options });
      chromeOf(id).reset();
      return info;
    }
    await open({ show: false, ...options });
    try {
      chromeOf(id).reset();
      const rest = update(id, { windows, title, backgroundColor });
      if (rest.backgroundColor !== backgroundColor) await windowCommand("options", { id, options: { backgroundColor: rest.backgroundColor } });
      await prepareTitleBar(id);
      if (show) await windowCommand("show", { id, focus: true });
      return await windowCall("info", { id }, isInfo);
    } catch (cause) {
      await windowCall("close", { id }, (value): value is unknown => true).catch(console.error);
      throw cause;
    }
  },
  update,
} : undefined;
