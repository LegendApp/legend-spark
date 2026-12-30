import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, statfsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const sharedDirectory = "/Users/Shared";

export function checkReleaseSpace(root: string, finish: boolean, stat: (path: string) => { bavail: number; bsize: number } = statfsSync) {
  const destinations = finish ? [root] : ["/System/Volumes/Data", root, process.env.TMPDIR ?? "/tmp", sharedDirectory];
  for (const destination of destinations) {
    const space = stat(destination);
    const available = space.bavail * space.bsize;
    if (available <= 25_000_000_000) throw new Error(`Insufficient disk space on ${destination}: ${(available / 1e9).toFixed(1)} GB available. Preserve the 15 GB reserve with 10 GB for the build. Review cleanup before resuming.`);
  }
}

// Swift can embed absolute diagnostic paths even with compiler prefix maps.
// Keep both the incremental build and the resumable signing project outside HOME.
export function releaseHome(root: string, shared = sharedDirectory, home = os.homedir()) {
  const key = createHash("sha256").update(realpathSync(root)).digest("hex").slice(0, 16);
  const uid = process.getuid!();
  const directory = path.join(realpathSync(shared), `.legend-spark-release-${uid}-${key}`);
  const relative = path.relative(realpathSync(home), directory);
  if (relative !== ".." && !relative.startsWith(".." + path.sep)) throw new Error("Spark release directory must be outside your home folder.");
  try { mkdirSync(directory, { mode: 0o700 }); }
  catch (error: any) { if (error.code !== "EEXIST") throw error; }
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077)) throw new Error(`Expected a private, owned Spark release directory at ${directory}`);
  return directory;
}
