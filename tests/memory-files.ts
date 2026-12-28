import { SparkError } from "../packages/desktop-app/src/contracts";
import type { FileProvider } from "../packages/file-system/src/ios/provider";
import { baseName, isWithin, joinPath, parentPath } from "../packages/desktop-app/src/ios/paths";

const missing = (path: string) => new SparkError("E_NOT_FOUND", `Nothing is at ${path}`);

/** A FileProvider in memory. Null marks a folder. fail makes the next call of a method reject. */
export function memoryFiles(initial: Record<string, string | null> = {}) {
  const files = new Map<string, Uint8Array | null>([["/", null]]);
  const modified = new Map<string, number>();
  const failures = new Map<string, Error>();
  let clock = 1;
  const put = (path: string, value: Uint8Array | null) => {
    files.set(path, value);
    modified.set(path, clock++);
  };
  const addFolders = (path: string) => {
    if (files.has(path)) return;
    addFolders(parentPath(path));
    put(path, null);
  };
  for (const [path, text] of Object.entries(initial)) {
    addFolders(parentPath(path));
    put(path, text === null ? null : new TextEncoder().encode(text));
  }
  const failing = (method: string) => {
    const error = failures.get(method);
    failures.delete(method);
    if (error) throw error;
  };
  const get = (path: string) => {
    const value = files.get(path);
    if (value === undefined) throw missing(path);
    return value;
  };
  const below = (path: string) => [...files.keys()].filter(key => isWithin(key, path));
  const provider: FileProvider = {
    async stat(path) {
      const value = get(path);
      return { type: value === null ? "directory" : "file", size: value?.length ?? 0, modifiedAt: modified.get(path) ?? 0, identity: String(modified.get(path)) };
    },
    async listEntries(path) {
      get(path);
      return [...files].filter(([key]) => key !== "/" && parentPath(key) === path).map(([key, value]) => ({ name: baseName(key), type: value === null ? "directory" as const : "file" as const }));
    },
    async readText(path) {
      return new TextDecoder("utf-8", { fatal: true }).decode(await provider.readBytes(path));
    },
    async writeText(path, text) {
      await provider.writeBytes(path, new TextEncoder().encode(text));
    },
    async readBytes(path, range) {
      const bytes = get(path)!;
      return range ? bytes.slice(range.offset, range.offset + range.length) : bytes;
    },
    async writeBytes(path, bytes) {
      failing("writeBytes");
      get(parentPath(path));
      put(path, bytes);
    },
    async mkdir(path) { addFolders(path); },
    async remove(path) { for (const key of below(path)) files.delete(key); },
    async copy(source, destination) {
      get(source);
      for (const key of below(source)) put(destination + key.slice(source.length), files.get(key)!);
    },
    async move(source, destination) {
      failing(`move ${destination}`);
      await provider.copy(source, destination);
      await provider.remove(source);
    },
    async trash(path) { await provider.move(path, joinPath("/Trash", baseName(path))); },
  };
  return {
    provider,
    failNext: (method: string, error = new SparkError("E_NATIVE", "failed")) => failures.set(method, error),
    paths: () => [...files].filter(([, value]) => value !== null).map(([path]) => path).sort(),
  };
}
