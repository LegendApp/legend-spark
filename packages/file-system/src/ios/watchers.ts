import { SparkError, asyncRegistration, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { isWithin, joinPath, parentPath } from "@legendapp/spark-desktop-app/src/ios/paths";
import type { FileProvider } from "./provider";

const pollInterval = 2000;

type Watcher = {
  provider: FileProvider;
  path: string;
  recursive: boolean;
  polled: boolean;
  signature?: string;
  notify: () => void;
};

export type ForegroundSource = { isActive(): boolean; onActive(listener: () => void): void };

/**
 * iOS has no change events for files, so a watcher hears about writes made through this app right away, compares its file
 * or folder every two seconds while the app is in front, and compares again when the app returns to the front. A recursive
 * watch only compares on return, because walking a large folder on a timer would cost battery.
 */
export function createWatchers(foreground: ForegroundSource) {
  const watchers = new Set<Watcher>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let started = false;
  let checking = false;

  async function describe(provider: FileProvider, path: string, recursive: boolean): Promise<string> {
    try {
      const info = await provider.stat(path);
      if (info.type !== "directory") return `${info.modifiedAt}:${info.size}`;
      const entries = (await provider.listEntries(path)).sort((a, b) => a.name < b.name ? -1 : 1);
      if (!recursive) return entries.map((entry) => entry.name).join("\0");
      const children = [];
      for (const entry of entries) children.push(`${entry.name}\0${await describe(provider, joinPath(path, entry.name), true)}`);
      return `[${children.join("\0")}]`;
    } catch (error) {
      if (error instanceof SparkError && error.code === "E_NOT_FOUND") return "missing";
      throw error;
    }
  }

  async function check(includeRecursive: boolean) {
    if (checking) return;
    checking = true;
    try {
      for (const watcher of [...watchers]) {
        if (!watcher.polled || (watcher.recursive && !includeRecursive)) continue;
        // A disconnected provider or an unreadable folder is not a change.
        const signature = await describe(watcher.provider, watcher.path, watcher.recursive).catch(() => undefined);
        if (signature === undefined || !watchers.has(watcher)) continue;
        // A recursive watch that lost its baseline reports a change, because one may have been missed.
        const changed = watcher.signature === undefined ? watcher.recursive : watcher.signature !== signature;
        watcher.signature = signature;
        if (changed) watcher.notify();
      }
    } finally {
      checking = false;
    }
  }

  function updateTimer() {
    const needed = [...watchers].some((watcher) => watcher.polled && !watcher.recursive);
    if (needed && !timer) timer = setInterval(() => { if (foreground.isActive()) void check(false); }, pollInterval);
    else if (!needed && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  return {
    async watch(provider: FileProvider, path: string, recursive: boolean, listener: () => void): Promise<AsyncRegistration> {
      const watcher: Watcher = { provider, path, recursive, polled: !provider.watch, notify: () => { if (watchers.has(watcher)) listener(); } };
      if (watcher.polled) watcher.signature = await describe(provider, path, recursive);
      watchers.add(watcher);
      let external: AsyncRegistration | undefined;
      try {
        external = await provider.watch?.(path, watcher.notify, { recursive });
      } catch (error) {
        watchers.delete(watcher);
        throw error;
      }
      if (!started) {
        started = true;
        foreground.onActive(() => void check(true));
      }
      updateTimer();
      return asyncRegistration(() => { watchers.delete(watcher); updateTimer(); }, async () => { await external?.remove(); });
    },

    /** Reports a write, creation or removal made through this app. */
    changed(provider: FileProvider, path: string) {
      const parent = parentPath(path);
      for (const watcher of watchers) {
        if (watcher.provider !== provider || !watcher.polled) continue;
        const affected = watcher.path === path || watcher.path === parent || isWithin(watcher.path, path)
          || (watcher.recursive && isWithin(path, watcher.path));
        if (!affected) continue;
        // The next comparison starts from this change instead of reporting it twice.
        watcher.signature = undefined;
        setTimeout(watcher.notify, 0);
      }
    },
  };
}
