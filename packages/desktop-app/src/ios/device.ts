import { SparkError, type SparkErrorCode } from "../contracts";
import { File, Paths } from "expo-file-system";
import * as Legacy from "expo-file-system/legacy";

import { baseName, fileURL, joinPath, localPath, parentPath } from "./paths";

const trashLifetime = 30 * 24 * 60 * 60 * 1000;

const directoryPath = (url: string | null) => localPath(url);
export const documentsPath = () => directoryPath(Legacy.documentDirectory);
export const containerPath = () => parentPath(documentsPath());
/** The folders Spark owns, named as on macOS. The container already belongs to one app, so they need no bundle ID. */
export const dataPath = () => `${containerPath()}/Library/Application Support/Spark`;
export const cachePath = () => joinPath(directoryPath(Legacy.cacheDirectory), "Spark");
// Expo refuses to create files in the system's temporary folder.
export const temporaryPath = () => joinPath(directoryPath(Legacy.cacheDirectory), "SparkTemporary");
export const trashPath = () => `${containerPath()}/Library/Application Support/SparkTrash`;

/** Expo's native errors say little, so the state of the path decides the code. */
function explain(cause: unknown, path: string, fallback: SparkErrorCode = "E_NATIVE"): SparkError {
  if (cause instanceof SparkError) return cause;
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/no space|out of space/i.test(message)) return new SparkError("E_NO_SPACE", "The device is out of storage", { cause });
  if (!Paths.info(fileURL(path)).exists) return new SparkError("E_NOT_FOUND", `Nothing is at ${path}`, { cause });
  return new SparkError(fallback, `Could not use ${path}: ${message}`, { cause });
}

function type(path: string): "file" | "directory" | undefined {
  const info = Paths.info(fileURL(path));
  return info.exists ? info.isDirectory ? "directory" : "file" : undefined;
}

export const isPresent = (path: string) => type(path) !== undefined;

async function readRange(path: string, offset: number, length: number) {
  const handle = new File(fileURL(path)).open();
  try {
    handle.offset = offset;
    return handle.readBytes(length);
  } finally {
    handle.close();
  }
}

/** Expo's byte readers ask to write as well, which it refuses for the app's own resources and other read-only files. */
async function readReadOnly(path: string, range?: { offset: number; length: number }) {
  const base64 = await Legacy.readAsStringAsync(fileURL(path), {
    encoding: "base64", ...(range && { position: range.offset, length: range.length }),
  });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function emptyOldTrash() {
  const trash = trashPath();
  if (!type(trash)) return;
  for (const name of await Legacy.readDirectoryAsync(fileURL(trash))) {
    const trashedAt = Number(name.split("-")[0]);
    if (Date.now() - trashedAt > trashLifetime) await Legacy.deleteAsync(fileURL(joinPath(trash, name)), { idempotent: true });
  }
}
let emptiedTrash = false;
let nextTrash = 0;

export interface DeviceFileInfo { type: "file" | "directory"; size: number; modifiedAt: number; identity?: string }

/** The app's own files, and files from other apps while iOS grants access to them. */
export const deviceFiles = {
  async stat(path: string): Promise<DeviceFileInfo> {
    const kind = type(path);
    if (!kind) throw new SparkError("E_NOT_FOUND", `Nothing is at ${path}`);
    // Expo's own folder info adds up every file inside, which a stat must not do.
    const file = new File(fileURL(path));
    if (kind === "directory") return { type: kind, size: 0, modifiedAt: file.modificationTime ?? 0 };
    const { size = 0, modificationTime = 0, creationTime = 0 } = file.info();
    return { type: kind, size, modifiedAt: modificationTime, identity: `${creationTime}:${modificationTime}:${size}` };
  },
  async listEntries(path: string): Promise<{ name: string; type: "file" | "directory" }[]> {
    if (type(path) === "file") throw new SparkError("E_INVALID_ARGUMENT", `Not a folder: ${path}`);
    try {
      const names = await Legacy.readDirectoryAsync(fileURL(path));
      return names.flatMap(name => {
        const kind = type(joinPath(path, name));
        return kind ? [{ name, type: kind }] : [];
      });
    } catch (error) {
      throw explain(error, path);
    }
  },
  async readText(path: string): Promise<string> {
    try {
      return await Legacy.readAsStringAsync(fileURL(path));
    } catch (error) {
      if (type(path) === "directory") throw new SparkError("E_INVALID_ARGUMENT", `Not a file: ${path}`, { cause: error });
      throw explain(error, path, "E_INVALID_DATA");
    }
  },
  async writeText(path: string, text: string): Promise<void> {
    try {
      await Legacy.writeAsStringAsync(fileURL(path), text);
    } catch (error) {
      throw explain(error, parentPath(path));
    }
  },
  async readBytes(path: string, range?: { offset: number; length: number }): Promise<Uint8Array> {
    try {
      return range ? await readRange(path, range.offset, range.length) : await new File(fileURL(path)).bytes();
    } catch (error) {
      return readReadOnly(path, range).catch(() => { throw explain(error, path); });
    }
  },
  async writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    // Expo writes bytes in place, so they go to a neighbor first. An interrupted write then leaves the old file alone.
    const temporary = joinPath(parentPath(path), `.${baseName(path)}.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    try {
      new File(fileURL(temporary)).write(bytes);
      await Legacy.moveAsync({ from: fileURL(temporary), to: fileURL(path) });
    } catch (error) {
      await Legacy.deleteAsync(fileURL(temporary), { idempotent: true }).catch(() => {});
      throw explain(error, parentPath(path));
    }
  },
  async mkdir(path: string, { recursive }: { recursive: boolean }): Promise<void> {
    try {
      await Legacy.makeDirectoryAsync(fileURL(path), { intermediates: recursive });
    } catch (error) {
      if (type(path) === "file") throw new SparkError("E_ALREADY_EXISTS", `A file is already at ${path}`, { cause: error });
      throw explain(error, parentPath(path));
    }
  },
  async remove(path: string): Promise<void> {
    try {
      await Legacy.deleteAsync(fileURL(path), { idempotent: true });
    } catch (error) {
      throw explain(error, path);
    }
  },
  async copy(source: string, destination: string): Promise<void> {
    try {
      await Legacy.copyAsync({ from: fileURL(source), to: fileURL(destination) });
    } catch (error) {
      throw explain(error, source);
    }
  },
  async move(source: string, destination: string): Promise<void> {
    try {
      await Legacy.moveAsync({ from: fileURL(source), to: fileURL(destination) });
    } catch (error) {
      throw explain(error, source);
    }
  },
  async trash(path: string): Promise<void> {
    const folder = joinPath(trashPath(), `${Date.now()}-${++nextTrash}`);
    await deviceFiles.mkdir(folder, { recursive: true });
    await deviceFiles.move(path, joinPath(folder, baseName(path)));
    if (!emptiedTrash) {
      emptiedTrash = true;
      void emptyOldTrash().catch(() => { emptiedTrash = false; });
    }
  },
};
