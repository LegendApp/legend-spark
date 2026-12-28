import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { listEntries, type FileScanOptions, type FileScanResult } from "@legendapp/spark-file-system";

const skippedFolders = new Set([".git", "node_modules"]);
const foldersAtOnce = 8;

/** Every file below one folder. Windows has no native `scanFiles`. This never opens the folders that a text search leaves out. */
export async function listFiles([root]: readonly string[], { onBatch, signal }: FileScanOptions): Promise<FileScanResult> {
  const folders = [{ path: root, relativePath: "" }];
  let totalFiles = 0;
  while (folders.length) {
    await Promise.all(folders.splice(0, foldersAtOnce).map(async folder => {
      const entries = await listEntries(folder.path).catch(error => {
        // A folder inside can be private or gone.
        if (!folder.relativePath) throw error;
        return [];
      });
      if (signal?.aborted) throw new SparkError("E_ABORTED", "The listing was stopped");
      const files = entries.filter(({ type }) => type === "file").map(({ name, path }) => ({
        name, path, extension: "", relativePath: folder.relativePath + name, rootIndex: 0, skipped: false,
      }));
      for (const { name, path, type } of entries) {
        if (type === "directory" && !skippedFolders.has(name)) folders.push({ path, relativePath: `${folder.relativePath}${name}/` });
      }
      totalFiles += files.length;
      if (files.length) onBatch?.({ completedRoots: 0, files, rootIndex: 0, totalRoots: 1 });
    }));
  }
  return { errors: [], totalFiles, totalRoots: 1 };
}
