import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { ToolbarItem, WindowChromeEvent, WindowsWindowOptions } from "@legendapp/spark-desktop-app/src/contracts/windowChrome";
import { useSyncExternalStore } from "react";

import { configureTitleBar, readWindowChrome, type TitleBarOptions } from "../native/shell";
import { isWindowDark, type WindowsTheme, windowsTheme } from "../theme";

/** What Spark draws around a window's content instead of the system's title bar: the window's `windows` options, and two of its others. */
export interface WindowChrome extends WindowsWindowOptions { title?: string; backgroundColor?: string }

interface SearchField { focus: () => void; setText: (text: string) => void }
class ChromeStore {
  #chrome: WindowChrome | undefined;
  readonly #listeners = new Set<() => void>();
  readonly #events = new Set<(event: WindowChromeEvent) => void>();
  readonly #searches = new Map<string, SearchField>();
  readonly #id: string;
  constructor(id: string) { this.#id = id; this.#chrome = readWindowChrome(id); }

  /** Undefined for a window with the system's title bar. */
  get = () => this.#chrome;
  /** Groups merge, and lists of items replace the ones before. */
  update(change: WindowChrome) {
    const { titleBar, toolbar } = this.#chrome ?? {};
    const next = { ...this.#chrome, ...change, titleBar: { ...titleBar, ...change.titleBar }, toolbar: { ...toolbar, ...change.toolbar } };
    // Apps often set the same options on each render.
    if (JSON.stringify(next) === JSON.stringify(this.#chrome)) return;
    this.#set(next);
  }
  /** For a window that just opened, because the one before with its ID may have had a title bar of its own. */
  reset() { if (this.#chrome) this.#set(undefined); }
  #set(chrome: WindowChrome | undefined) {
    this.#chrome = chrome;
    for (const listener of [...this.#listeners]) listener();
  }
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  onEvent(listener: (event: WindowChromeEvent) => void) {
    this.#events.add(listener);
    return () => { this.#events.delete(listener); };
  }
  emit(event: WindowChromeEvent) { for (const listener of [...this.#events]) listener(event); }

  addSearch(itemId: string, field: SearchField) {
    this.#searches.set(itemId, field);
    return () => { if (this.#searches.get(itemId) === field) this.#searches.delete(itemId); };
  }
  focusSearch(itemId: string, value?: string) {
    const field = this.#searches.get(itemId);
    if (!field) throw this.#missing("search field", itemId);
    if (value !== undefined) field.setText(value);
    field.focus();
  }
  setItemText(itemId: string, text: string) {
    const items = this.#chrome?.toolbar?.items ?? [];
    const item = items.find(({ id, type }) => id === itemId && (type === "label" || type === "search"));
    if (!item) throw this.#missing("label or search field", itemId);
    this.update({ toolbar: { items: items.map((other) => (other === item ? { ...item, [item.type === "label" ? "text" : "value"]: text } as ToolbarItem : other)) } });
    // The user may have typed since the app last set the same text.
    this.#searches.get(itemId)?.setText(text);
  }
  #missing(what: string, itemId: string) { return new SparkError("E_NOT_FOUND", `The toolbar of window ${this.#id} has no ${what} with the ID ${itemId}`); }
}

const stores = new Map<string, ChromeStore>();
export function chromeOf(windowId: string): ChromeStore {
  let store = stores.get(windowId);
  if (!store) stores.set(windowId, store = new ChromeStore(windowId));
  return store;
}
export function useWindowChrome(windowId: string): WindowChrome | undefined {
  const store = chromeOf(windowId);
  return useSyncExternalStore(store.subscribe, store.get);
}

const none: readonly ToolbarItem[] = [];
export const toolbarItems = ({ toolbar }: WindowChrome) => (toolbar?.visible === false ? none : toolbar?.items ?? none);
/** Only the title is in the bar, as in a settings window. */
export const isPlain = (chrome: WindowChrome) => chrome.menuBar === false && !toolbarItems(chrome).length && !chrome.titleBar?.controls?.length;

const titleBarHeight = 48, plainTitleBarHeight = 32;
const isClear = (color: string) => /^#[0-9a-f]{6}00$/i.test(color);
export const hasMica = ({ backdrop, backgroundColor }: WindowChrome) => (backdrop ?? (backgroundColor === undefined || isClear(backgroundColor) ? "mica" : "none")) === "mica";
/** What Windows draws in a window's title bar, and behind the window. */
export function titleBarOptions({ colors, dark, highContrast, transparency }: WindowsTheme, chrome: WindowChrome): Omit<TitleBarOptions, "passthrough"> {
  return {
    backdrop: transparency && hasMica(chrome) ? "mica" : "none", chrome: JSON.stringify(chrome), dark, foreground: colors.text,
    height: isPlain(chrome) ? plainTitleBarHeight : titleBarHeight,
    hover: highContrast ? colors.accent : colors.subtleHover, hoverForeground: highContrast ? colors.onAccent : colors.text,
    inactiveForeground: colors.textDisabled, pressed: highContrast ? colors.accent : colors.subtlePressed,
  };
}

/** What is behind the content. Nothing is where Mica shows. */
export function windowBackground(theme: WindowsTheme, chrome: WindowChrome) {
  if (titleBarOptions(theme, chrome).backdrop === "mica") return undefined;
  const { backgroundColor } = chrome;
  return theme.highContrast || hasMica(chrome) || !backgroundColor || isClear(backgroundColor) ? theme.colors.window : backgroundColor;
}

/** Gives a window its title bar while it is hidden. Changing the frame of a visible one makes it blink. */
export async function prepareTitleBar(windowId: string): Promise<void> {
  const chrome = chromeOf(windowId).get();
  if (chrome) await configureTitleBar(windowId, { ...titleBarOptions(windowsTheme(isWindowDark(windowId) ? "dark" : "light"), chrome), passthrough: [] });
}
