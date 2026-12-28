import type { SidebarSplitViewAppearance } from "@legendapp/spark-ui/src/appkit-split-view";
import { identifier } from "@legendapp/spark-ui/src/specialized";
import { SparkError, nativeError } from "@legendapp/spark-desktop-app/src/contracts";
import type { WindowUpdateOptions } from "@legendapp/spark-desktop-windows/src/types";
import { Children, Fragment, isValidElement, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

let windowsApi: Promise<typeof import("@legendapp/spark-desktop-windows/src/api")> | undefined;
const loadWindowsApi = () => windowsApi ??= import("@legendapp/spark-desktop-windows/src/api");

export interface SettingsPageProps<PageId extends string = string> {
  id: PageId;
  title: string;
  icon: string;
  heading?: string | false;
  children: ReactNode;
}

export function SettingsPage({ children }: SettingsPageProps) {
  return <>{children}</>;
}

export type SettingsWindowSelectionProps<PageId extends string = string> =
  | { selectedPageId: PageId; defaultPageId?: never; onSelectionChange: (pageId: PageId) => void }
  | { selectedPageId?: never; defaultPageId?: PageId; onSelectionChange?: (pageId: PageId) => void };

export type SettingsWindowProps<PageId extends string = string> = SettingsWindowSelectionProps<PageId> & {
  /** Immutable for this mount. Remount to change the owning window. */
  windowId: string;
  children: ReactNode;
  appearance?: SidebarSplitViewAppearance;
  onError?: (error: SparkError) => void;
};

export type VirtualizedSettingsWindowProps<PageId extends string = string> = SettingsWindowProps<PageId>;

export function childPages<PageId extends string>(children: ReactNode): SettingsPageProps<PageId>[] {
  const pages: SettingsPageProps<PageId>[] = [];
  Children.forEach(children, child => {
    if (child === null) return;
    if (isValidElement<{ children: ReactNode }>(child) && child.type === Fragment) {
      pages.push(...childPages<PageId>(child.props.children));
    } else if (isValidElement<SettingsPageProps<PageId>>(child) && child.type === SettingsPage) {
      pages.push(child.props);
    } else {
      throw new SparkError("E_INVALID_ARGUMENT", "Settings windows require SettingsPage children or fragments");
    }
  });
  return pages;
}

export function useSettingsSelection<PageId extends string>(props: SettingsWindowProps<PageId>, pages: readonly SettingsPageProps<PageId>[]) {
  const { windowId, selectedPageId, defaultPageId, onSelectionChange } = props;
  const controlled = selectedPageId !== undefined;
  const identity = useRef({ windowId, controlled });
  identifier(windowId, "settings window ID");
  if (identity.current.windowId !== windowId) throw new SparkError("E_INVALID_ARGUMENT", "Settings windowId must be nonempty and immutable; remount to change it");
  if (identity.current.controlled !== controlled || (controlled && defaultPageId !== undefined) || (controlled && typeof onSelectionChange !== "function")) throw new SparkError("E_INVALID_ARGUMENT", "Settings selection must have one stable owner");
  const ids = new Set<string>();
  for (const page of pages) {
    identifier(page.id, "settings page ID");
    identifier(page.title, "settings page title");
    identifier(page.icon, "settings page icon");
    if (page.heading !== undefined && page.heading !== false) identifier(page.heading, "settings page heading");
    if (ids.has(page.id)) throw new SparkError("E_INVALID_ARGUMENT", "Settings page IDs must be unique");
    ids.add(page.id);
  }
  if (!pages.length || (controlled && !ids.has(selectedPageId))) throw new SparkError("E_INVALID_ARGUMENT", "Settings selection must identify an existing page");
  const [local, setLocal] = useState(() => {
    if (defaultPageId !== undefined && !ids.has(defaultPageId)) throw new SparkError("E_INVALID_ARGUMENT", "Unknown default settings page");
    return defaultPageId ?? pages[0].id;
  });
  const selected = controlled ? selectedPageId : ids.has(local) ? local : pages[0].id;
  useEffect(() => { if (!controlled && local !== selected) setLocal(selected); }, [controlled, local, selected]);
  const [revision, setRevision] = useState(0);
  const requestSelection = useCallback((id: PageId) => {
    // A controlled parent may keep its value, so request a scroll even if it stays the same.
    if (controlled) setRevision(value => value + 1);
    else setLocal(id);
    onSelectionChange?.(id);
  }, [controlled, onSelectionChange]);
  return { selected, requestSelection, revision };
}

/** Applies the window's options, and shows it once `show` is called. */
export function useSettingsWindow(windowId: string, title: string | undefined, appearance: SidebarSplitViewAppearance, onError: SettingsWindowProps["onError"]) {
  const errorRef = useRef(onError); errorRef.current = onError;
  const active = useRef(false);
  const ready = useRef(false);
  const shown = useRef(false);
  const report = useCallback((cause: unknown) => {
    if (active.current) {
      const error = nativeError(cause);
      if (errorRef.current) errorRef.current(error); else console.error(error);
    }
  }, []);
  const show = useCallback(() => {
    ready.current = true;
    if (!active.current || shown.current) return;
    shown.current = true;
    void loadWindowsApi().then(async windows => {
      if (!active.current) { shown.current = false; return; }
      await windows.showWindow(windowId);
    }).catch(cause => { shown.current = false; report(cause); });
  }, [report, windowId]);
  useLayoutEffect(() => { active.current = true; if (ready.current) show(); return () => { active.current = false; }; }, [show]);
  useEffect(() => {
    let current = true;
    void loadWindowsApi().then(async windows => {
      if (current) await windows.setWindowOptions(windowId, { title, appearance } satisfies WindowUpdateOptions);
    }).catch(cause => { if (current) report(cause); });
    return () => { current = false; };
  }, [appearance, report, title, windowId]);
  return { report, show };
}
