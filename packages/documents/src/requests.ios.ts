import { baseName, fromStoredPath, joinPath, localPath, toStoredPath } from "@legendapp/spark-desktop-app/src/ios/paths";
import { containerPath } from "@legendapp/spark-desktop-app/src/ios/device";
import { exists, getDirectory, readText, writeText } from "@legendapp/spark-file-system";
import { providerLocation } from "@legendapp/spark-file-system/src/ios/provider";
import type { RecentDocument } from "./requests";
export { subscribeToOpenRequests, type OpenRequest } from "@legendapp/spark-desktop-app/src/open-requests";
export type { RecentDocument } from "./requests";

// iOS keeps no list of recent documents, so Spark does.
const maxRecents = 20;
let updates: Promise<unknown> = Promise.resolve();
const recentsPath = async () => joinPath(await getDirectory("data"), "recent-documents.json");

async function readRecents(): Promise<string[]> {
  // Missing on first use. A damaged list costs only a convenience.
  try {
    const stored: unknown = JSON.parse(await readText(await recentsPath()));
    return Array.isArray(stored) ? stored.filter(path => typeof path === "string") : [];
  } catch { return []; }
}

function updateRecents(change: (paths: string[]) => string[]): Promise<void> {
  const update = updates.catch(() => {}).then(async () => writeText(await recentsPath(), JSON.stringify(change(await readRecents()))));
  updates = update;
  return update;
}

export async function noteRecentDocument(path: string): Promise<void> {
  const stored = providerLocation(path) ? path : toStoredPath(localPath(path), containerPath());
  await updateRecents(paths => [stored, ...paths.filter(other => other !== stored)].slice(0, maxRecents));
}
export function clearRecentDocuments(): Promise<void> { return updateRecents(() => []); }

/** Newest first. Files that are gone are left out. A provider's files stay listed: asking one that is out of reach would hold up the list. */
export async function getRecentDocuments(): Promise<RecentDocument[]> {
  await updates.catch(() => {});
  const paths = (await readRecents()).map(path => fromStoredPath(path, containerPath()));
  const present = await Promise.all(paths.map(path => providerLocation(path) ? true : exists(path).catch(() => true)));
  return paths.filter((_, index) => present[index]).map(path => ({ path, name: baseName(path) }));
}
