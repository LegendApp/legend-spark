import type { NativeWindowInfo } from "./transport";
import type { WindowOpenOptions, WindowUpdateOptions } from "./types";
/** The title bar that Spark draws in a window with `windows` options. Only Windows has one. */
export interface WindowFrame {
  /** Opens the window and gives it its title bar before it shows. */
  open(options: WindowOpenOptions, open: (options: WindowOpenOptions) => Promise<NativeWindowInfo>): Promise<NativeWindowInfo>;
  /** The options that are left for the native window. */
  update(id: string, options: WindowUpdateOptions): WindowUpdateOptions;
}
export const windowFrame: WindowFrame | undefined = undefined;
