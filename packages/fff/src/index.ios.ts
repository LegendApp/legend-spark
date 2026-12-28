import { SparkError, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { readText, scanFiles, stat, watch } from "@legendapp/spark-file-system";
import type { FffFactory, FileFinder as Finder } from "./FFF.nitro";
import { createTextSearch } from "./text-search";

export type * from "./FFF.nitro";
export type FileFinder = Finder;

const unavailable = (name: string) => async (): Promise<never> => {
  throw new SparkError("E_UNSUPPORTED_PLATFORM", `FFF's ${name} requires macOS`);
};
const unsupported = [
  "directorySearch", "fileSearch", "getHistoricalQuery", "getScanProgress", "glob", "grep", "healthCheck", "isScanning", "layerFileCount",
  "listLayers", "loadBase", "loadLayer", "mapLayer", "mixedSearch", "refreshGitStatus", "reindex", "saveLayer", "scanFiles", "trackQuery",
  "unwatch", "waitForWatcher", "watch",
] satisfies (keyof Finder)[];
const settle = async (work: Promise<unknown>, timeoutMs = 120_000) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work.then(() => true), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); })]);
  } finally {
    clearTimeout(timer);
  }
};

/** FFF is a native macOS index. iOS has only `multiGrep`, which searches in JavaScript. Everything else rejects. */
async function create({ basePath, waitForScan = true, disableWatch = false }: Parameters<FffFactory["create"]>[0]): Promise<Finder> {
  if ((await stat(basePath)).type !== "directory") throw new SparkError("E_INVALID_ARGUMENT", "Expected a folder to search");
  const search = createTextSearch({ readText, scanFiles, stat }, basePath);
  let watcher: AsyncRegistration | undefined;
  if (!disableWatch) watcher = await watch(basePath, search.markStale, { recursive: true }).catch(() => undefined);
  if (waitForScan) await search.ready();
  let closed = false;
  const finder: Partial<Finder> = {
    ...Object.fromEntries(unsupported.map(name => [name, unavailable(name)])),
    async multiGrep(options) {
      if (closed) throw new SparkError("E_CLOSED", "The search was closed");
      if (options.constraints) return unavailable("search constraints")();
      return search.grep(options);
    },
    waitForScan: timeoutMs => settle(search.ready(), timeoutMs),
    waitForIndexReady: timeoutMs => settle(search.ready(), timeoutMs),
    getBasePath: async () => basePath,
    cancelSearches: search.cancel,
    async close() {
      if (closed) return;
      closed = true;
      search.cancel();
      await watcher?.remove();
    },
  };
  // Callers use only the methods above, not Nitro's own members.
  return finder as Finder;
}

export const FileFinder = {
  create,
  openMapped: unavailable("openMapped"),
  healthCheckStatic: unavailable("healthCheckStatic"),
} as unknown as FffFactory;
