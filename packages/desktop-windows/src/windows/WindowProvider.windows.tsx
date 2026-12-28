import type { ComponentType } from "react";
import { WindowSurface } from "@legendapp/spark-windows-shell";
import { WindowProvider as SharedProvider, type WindowProviderProps } from "./WindowProvider.tsx";
export { useWindowId, type WindowProviderProps } from "./WindowProvider.tsx";
/** Also gives the content the window's own colors, and draws its popovers, sheets and dialogs over it. */
export function WindowProvider({ children, id }: WindowProviderProps) {
  return <SharedProvider id={id}><WindowSurface windowId={id}>{children}</WindowSurface></SharedProvider>;
}
export function withWindowProvider<P extends object>(Component: ComponentType<P>, id: string): ComponentType<P> {
  const Wrapped = (props: P) => <WindowProvider id={id}><Component {...props} /></WindowProvider>;
  Wrapped.displayName = `Window(${id})`;
  return Wrapped;
}
