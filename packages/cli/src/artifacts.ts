import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import path from "node:path";

export const releaseMapName = "main.jsbundle.map";

export function byteHash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function readMap(file: string): Buffer | undefined {
  try {
    if (lstatSync(file).isFile()) return readFileSync(file);
  } catch (error: any) {
    if (error.code !== "ENOENT") throw error;
  }
}

export function artifactHash(file: string): string {
  const hash = createHash("sha256");
  function visit(current: string) {
    const stat = lstatSync(current);
    hash.update(path.relative(file, current)).update(`:${stat.mode & 0o777}:`);
    if (stat.isSymbolicLink()) hash.update(`link:${readlinkSync(current)}`);
    else if (stat.isDirectory()) for (const name of readdirSync(current).sort()) visit(path.join(current, name));
    else hash.update(readFileSync(current));
  }
  visit(file);
  return hash.digest("hex");
}
