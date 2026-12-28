import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { FileInfo, FileScanOptions, FileScanResult, ScannedFile } from "../index";
import { baseName, extensionOf, joinPath } from "@legendapp/spark-desktop-app/src/ios/paths";
import type { FileProvider } from "./provider";

// Finder shows these folders as single files, so a scan does not look inside them.
const packageExtensions = new Set(["app", "appex", "bundle", "framework", "kext", "photoslibrary", "plugin", "xcodeproj", "xcworkspace"]);
const optionNames = ["extensions", "batchSize", "includeHidden", "includeStats", "skip", "onBatch", "onProgress", "signal"];
const maxDepth = 64;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function checkOptions(options: FileScanOptions, roots: number) {
  if (!options || typeof options !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected scan options");
  for (const key of Object.keys(options)) {
    if (!optionNames.includes(key)) throw new SparkError("E_UNSUPPORTED_OPTION", `Unsupported scan option: ${key}`);
  }
  const { batchSize, extensions, skip } = options;
  if (batchSize !== undefined && (!isCount(batchSize) || batchSize < 1 || batchSize > 10000)) {
    throw new SparkError("E_INVALID_ARGUMENT", "batchSize must be between 1 and 10000");
  }
  if (extensions?.some((value) => typeof value !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(value))) {
    throw new SparkError("E_INVALID_ARGUMENT", "Expected file extensions without dots or wildcards");
  }
  if (skip?.some((entry) => !isCount(entry?.rootIndex) || entry.rootIndex >= roots || !entry.relativePath || entry.relativePath.startsWith("/"))) {
    throw new SparkError("E_INVALID_ARGUMENT", "Invalid skipped file entry");
  }
}

export type ScanRoot = { provider: FileProvider; path: string; publicPath: (path: string) => string };

/** Walks each root in order, depth first and by name, and reports the matching files in batches. */
export async function scan(roots: readonly ScanRoot[], options: FileScanOptions): Promise<FileScanResult> {
  checkOptions(options, roots.length);
  const { batchSize = 64, extensions, includeHidden = false, includeStats = false, skip, onBatch, onProgress, signal } = options;
  const allowed = extensions?.length ? new Set(extensions.map((value) => value.toLowerCase())) : undefined;
  const skipped = new Set(skip?.map((entry) => `${entry.rootIndex}:${entry.relativePath}`));
  const errors: string[] = [];
  let totalFiles = 0;
  let completedRoots = 0;
  let batch: ScannedFile[] = [];

  const checkAborted = () => {
    if (signal?.aborted) throw new SparkError("E_ABORTED", "File scan aborted", { cause: signal.reason });
  };

  for (const [rootIndex, root] of roots.entries()) {
    const progress = () => ({ completedRoots, rootIndex, totalRoots: roots.length });
    const flush = () => {
      if (!batch.length) return;
      const files = batch;
      batch = [];
      onBatch?.({ ...progress(), files });
    };
    const add = async (path: string, relativePath: string, known?: FileInfo) => {
      const name = baseName(path);
      const extension = extensionOf(name);
      if (allowed && !allowed.has(extension)) return;
      const file: ScannedFile = {
        path: root.publicPath(path), name, extension, relativePath, rootIndex,
        skipped: skipped.has(`${rootIndex}:${relativePath}`),
      };
      if (includeStats) {
        // The file can go away between the listing and this call.
        const info = known ?? await root.provider.stat(path).catch(() => undefined);
        if (info) Object.assign(file, { modifiedAt: info.modifiedAt, size: info.size });
      }
      totalFiles += 1;
      batch.push(file);
      if (batch.length >= batchSize) flush();
    };
    const walk = async (directory: string, prefix: string, depth: number): Promise<void> => {
      checkAborted();
      let entries;
      try {
        entries = await root.provider.listEntries(directory);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
        return;
      }
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const { name, type } of entries) {
        if (!includeHidden && name.startsWith(".")) continue;
        const path = joinPath(directory, name);
        if (type !== "directory") {
          checkAborted();
          await add(path, prefix + name);
        } else if (depth < maxDepth && !packageExtensions.has(extensionOf(name))) await walk(path, `${prefix}${name}/`, depth + 1);
      }
    };

    checkAborted();
    try {
      const info = await root.provider.stat(root.path);
      if (info.type === "directory") await walk(root.path, "", 0);
      else await add(root.path, baseName(root.path), info);
    } catch (error) {
      if (!(error instanceof SparkError) || error.code !== "E_NOT_FOUND") throw error;
      errors.push(`Failed to enumerate: ${root.publicPath(root.path)}`);
    }
    checkAborted();
    flush();
    completedRoots += 1;
    onProgress?.(progress());
  }
  return { totalFiles, totalRoots: roots.length, errors };
}
