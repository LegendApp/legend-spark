import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import type { View } from "react-native";

export interface Layer { key: string; node: ReactNode; /** Nothing under it can be used until it closes. */ modal: boolean }

/** What a `WindowSurface` draws over its content, and which of its controls have had the keyboard. */
export class Layers {
  #shown: readonly Layer[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #removed = new Set<() => void>();
  /** What has the keyboard, and what had it before. */
  focused?: View;
  before?: View;

  get = () => this.#shown;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };
  add(added: Layer) {
    const known = this.#shown.some(({ key }) => key === added.key);
    this.#set(known ? this.#shown.map((layer) => (layer.key === added.key ? added : layer)) : [...this.#shown, added]);
  }
  remove(key: string) {
    if (this.#shown.some((layer) => layer.key === key)) this.#set(this.#shown.filter((layer) => layer.key !== key));
  }
  #set(next: readonly Layer[]) {
    this.#shown = next;
    for (const listener of [...this.#listeners]) listener();
  }

  /** Calls `listener` when the surface goes away, as when its window closes. */
  onRemoved(listener: () => void) {
    this.#removed.add(listener);
    return () => { this.#removed.delete(listener); };
  }
  /** On mount. The result is for the unmount. */
  mount(windowId: string) {
    mounted.push({ layers: this, windowId });
    return () => {
      mounted.splice(mounted.findIndex(({ layers }) => layers === this), 1);
      for (const listener of [...this.#removed]) listener();
    };
  }
}

/** React mounts the inner surface of a window first. */
const mounted: { layers: Layers; windowId: string }[] = [];
export const layersOf = (windowId: string) => mounted.find((entry) => entry.windowId === windowId)?.layers;

/** The surface around a view, which draws its popovers, sheets and dialogs. */
export const LayersContext = createContext<Layers | undefined>(undefined);
export const useLayers = () => useContext(LayersContext);

const none: readonly Layer[] = [];
export const useShownLayers = (layers: Layers | undefined) => useSyncExternalStore(layers?.subscribe ?? (() => () => {}), layers?.get ?? (() => none));
