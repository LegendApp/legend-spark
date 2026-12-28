import { SparkError, type AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { createFileHandle, iterateFile, writeFileChunks, type FileCall, type FileMode, type ReadChunksOptions } from "../handles";
import type { CoordinatedOptions, CopyMoveOptions, CreateDirectoryOptions, DirectoryEntry, DirectoryEntryInfo, FileInfo, FileScanOptions, FileScanResult, OpenFileOptions, RemoveOptions, TrashOptions, WatchOptions, WriteChunksOptions } from "../index";
import { booleanOption, checkedOptions } from "../native";
import { baseName, isWithin, joinPath, localPath, normalizePath, parentPath, relocate } from "@legendapp/spark-desktop-app/src/ios/paths";
import { providerLocation, type FileProvider } from "./provider";
import { scan } from "./scan";
import { createWatchers, type ForegroundSource } from "./watchers";

export type FileSystemSources = {
  device: FileProvider;
  /** The app's container right now. */
  container: () => string;
  /** Whether something is at a path on the device. */
  isPresent: (path: string) => boolean;
  foreground: ForegroundSource;
};

type Target = { provider: FileProvider; path: string; publicPath: (path: string) => string };

function invalid(message: string): never {
  throw new SparkError("E_INVALID_ARGUMENT", message);
}

function rejectCoordination(options: CoordinatedOptions) {
  if (booleanOption(options.coordinated, "coordinated", false)) throw new SparkError("E_UNSUPPORTED_PLATFORM", "File coordination is not supported on ios");
}

const hasCode = (error: unknown, code: string) => error instanceof SparkError && error.code === code;
let nextTemporary = 0;

/** The public file API over any FileProvider. It holds the rules every location shares, so a provider stays simple. */
export function createFileSystem({ device, container, isPresent, foreground }: FileSystemSources) {
  const watchers = createWatchers(foreground);
  // Runs guarded writes to one file in turn, so two of them cannot both pass the comparison.
  const guarded = new Map<string, Promise<unknown>>();

  function resolve(value: unknown): Target {
    const location = providerLocation(value);
    if (!location) return { provider: device, path: relocate(localPath(value), container(), isPresent), publicPath: path => path };
    return { provider: location.provider, path: normalizePath(location.path), publicPath: path => `${location.scheme}://${path}` };
  }

  async function find({ provider, path }: Target): Promise<FileInfo | undefined> {
    try {
      return await provider.stat(path);
    } catch (error) {
      if (hasCode(error, "E_NOT_FOUND")) return;
      throw error;
    }
  }

  async function requireParent({ provider, path, publicPath }: Target) {
    const parent = parentPath(path);
    if (parent === "/") return;
    const info = await find({ provider, path: parent, publicPath });
    if (!info) throw new SparkError("E_NOT_FOUND", `The folder does not exist: ${publicPath(parent)}`);
  }

  const temporaryName = ({ path }: Target, label: string) =>
    joinPath(parentPath(path), `.${baseName(path)}.${label}-${Date.now().toString(36)}-${++nextTemporary}`);

  async function transferAcross(from: Target, to: Target, info: FileInfo, destination: string) {
    if (info.type !== "directory") {
      await to.provider.writeBytes(destination, await from.provider.readBytes(from.path));
      return;
    }
    await to.provider.mkdir(destination, { recursive: false });
    for (const entry of await from.provider.listEntries(from.path)) {
      const source = { ...from, path: joinPath(from.path, entry.name) };
      await transferAcross(source, to, await source.provider.stat(source.path), joinPath(destination, entry.name));
    }
  }

  /** Publishes in one step, and puts the previous destination back if that step fails. */
  async function transfer(kind: "copy" | "move", source: string, destination: string, options: CopyMoveOptions) {
    checkedOptions(options, ["overwrite", "coordinated"], "copy/move");
    const overwrite = booleanOption(options.overwrite, "overwrite", false);
    rejectCoordination(options);
    const from = resolve(source), to = resolve(destination);
    const sameProvider = from.provider === to.provider;
    if (sameProvider && (isWithin(from.path, to.path) || isWithin(to.path, from.path))) {
      invalid("The source and destination overlap");
    }
    const info = await from.provider.stat(from.path);
    const existing = await find(to);
    if (existing && !overwrite) throw new SparkError("E_ALREADY_EXISTS", `Something is already at ${to.publicPath(to.path)}`);
    await requireParent(to);

    let staged: string | undefined, backup: string | undefined;
    try {
      if (kind === "copy" || !sameProvider) {
        staged = temporaryName(to, "copy");
        if (sameProvider) await from.provider.copy(from.path, staged);
        else await transferAcross(from, to, info, staged);
      }
      if (existing) {
        const path = temporaryName(to, "backup");
        await to.provider.move(to.path, path);
        backup = path;
      }
      await to.provider.move(staged ?? from.path, to.path);
      staged = undefined;
    } catch (error) {
      if (staged) await to.provider.remove(staged).catch(() => {});
      if (backup) await to.provider.move(backup, to.path);
      throw error;
    } finally {
      watchers.changed(to.provider, to.path);
    }
    if (backup) await to.provider.remove(backup);
    if (kind === "move") {
      if (!sameProvider) await from.provider.remove(from.path);
      watchers.changed(from.provider, from.path);
    }
  }

  // Handles share Spark's own validation. Writes collect in memory and are published on flush or close, because a
  // provider replaces whole files.
  type OpenHandle = { target: Target; bytes?: Uint8Array; length: number; dirty: boolean };
  const handles = new Map<string, OpenHandle>();
  let nextHandle = 0;

  async function publish(handle: OpenHandle) {
    if (!handle.dirty || !handle.bytes) return;
    await handle.target.provider.writeBytes(handle.target.path, handle.bytes.slice(0, handle.length));
    handle.dirty = false;
    watchers.changed(handle.target.provider, handle.target.path);
  }

  async function openHandle(value: string, mode: FileMode): Promise<string> {
    const target = resolve(value);
    const info = await find(target);
    if (info?.type === "directory") invalid("Expected a file, not a folder");
    if (mode === "createNew" && info) throw new SparkError("E_ALREADY_EXISTS", `Something is already at ${target.publicPath(target.path)}`);
    if ((mode === "read" || mode === "readWrite") && !info) throw new SparkError("E_NOT_FOUND", `No file at ${target.publicPath(target.path)}`);
    const handle: OpenHandle = { target, length: 0, dirty: false };
    if (mode === "readWrite") {
      handle.bytes = await target.provider.readBytes(target.path);
      handle.length = handle.bytes.length;
    } else if (mode !== "read") {
      await requireParent(target);
      handle.bytes = new Uint8Array(0);
      handle.dirty = true;
      await publish(handle);
    }
    const id = `file-${++nextHandle}`;
    handles.set(id, handle);
    return id;
  }

  const handleCall: FileCall = async <T>(method: string, args: object): Promise<T> => {
    const { id, path, mode, offset = 0, length = 0, bytes } = args as {
      id: string; path: string; mode: FileMode; offset?: number; length?: number; bytes?: Uint8Array;
    };
    if (method === "openFile") return await openHandle(path, mode) as T;
    const handle = handles.get(id);
    if (!handle) throw new SparkError("E_CLOSED", "File handle is closed");
    if (method === "readChunk") {
      const chunk = handle.bytes
        ? handle.bytes.slice(offset, Math.min(offset + length, handle.length))
        : await handle.target.provider.readBytes(handle.target.path, { offset, length });
      return new Uint8Array(chunk).buffer as T;
    }
    if (method === "writeChunk") {
      if (!handle.bytes) invalid("The file is open for reading only");
      const end = offset + bytes!.length;
      if (end > handle.bytes!.length) {
        const grown = new Uint8Array(Math.max(end, handle.bytes!.length * 2));
        grown.set(handle.bytes!);
        handle.bytes = grown;
      }
      handle.bytes!.set(bytes!, offset);
      handle.length = Math.max(handle.length, end);
      handle.dirty = true;
      return bytes!.length as T;
    }
    await publish(handle);
    if (method === "closeFile") handles.delete(id);
    return undefined as T;
  };

  async function openFile(path: string, options: OpenFileOptions = {}) {
    const { mode } = checkedOptions(options, ["mode"], "openFile");
    return createFileHandle(handleCall, path, mode);
  }

  async function write(path: string, options: CoordinatedOptions, label: string, action: (target: Target) => Promise<void>) {
    checkedOptions(options, ["coordinated"], label);
    rejectCoordination(options);
    const target = resolve(path);
    await action(target);
    watchers.changed(target.provider, target.path);
  }

  async function guardedWrite(path: string, expected: string, contents: string) {
    const target = resolve(path);
    const key = target.publicPath(target.path);
    const previous = guarded.get(key) ?? Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      if (await target.provider.readText(target.path) !== expected) return false;
      await target.provider.writeText(target.path, contents);
      watchers.changed(target.provider, target.path);
      return true;
    });
    guarded.set(key, operation);
    try {
      return { written: await operation };
    } finally {
      if (guarded.get(key) === operation) guarded.delete(key);
    }
  }

  async function readEntries(path: string): Promise<DirectoryEntryInfo[]> {
    const { provider, path: directory, publicPath } = resolve(path);
    const entries = await provider.listEntries(directory);
    return entries
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      .map(({ name, type }) => ({ name, path: publicPath(joinPath(directory, name)), type }));
  }

  return {
    async readText(path: string, options: CoordinatedOptions = {}): Promise<string> {
      rejectCoordination(checkedOptions(options, ["coordinated"], "readText"));
      const target = resolve(path);
      return target.provider.readText(target.path);
    },
    async readBytes(path: string, options: CoordinatedOptions = {}): Promise<Uint8Array> {
      rejectCoordination(checkedOptions(options, ["coordinated"], "readBytes"));
      const target = resolve(path);
      return target.provider.readBytes(target.path);
    },
    async writeText(path: string, text: string, options: CoordinatedOptions = {}): Promise<void> {
      if (typeof text !== "string") invalid("Expected a text string");
      await write(path, options, "writeText", target => target.provider.writeText(target.path, text));
    },
    async writeBytes(path: string, bytes: Uint8Array, options: CoordinatedOptions = {}): Promise<void> {
      if (!(bytes instanceof Uint8Array)) invalid("Expected Uint8Array");
      await write(path, options, "writeBytes", target => target.provider.writeBytes(target.path, bytes));
    },
    async writeTextIfUnchanged(path: string, expected: string, contents: string): Promise<{ written: boolean }> {
      if (typeof expected !== "string" || typeof contents !== "string") invalid("Expected text strings");
      return guardedWrite(path, expected, contents);
    },
    async stat(path: string): Promise<FileInfo> {
      const target = resolve(path);
      return target.provider.stat(target.path);
    },
    async exists(path: string): Promise<boolean> {
      return !!await find(resolve(path));
    },
    async list(path: string): Promise<DirectoryEntry[]> {
      return (await readEntries(path)).map(({ name, path: entryPath }) => ({ name, path: entryPath }));
    },
    async listEntries(path: string): Promise<DirectoryEntryInfo[]> {
      return readEntries(path);
    },
    async mkdir(path: string, options: CreateDirectoryOptions = {}): Promise<void> {
      const recursive = booleanOption(checkedOptions(options, ["recursive"], "recursive").recursive, "recursive", true);
      const target = resolve(path);
      const existing = await find(target);
      if (existing) {
        if (existing.type === "directory" && recursive) return;
        throw new SparkError("E_ALREADY_EXISTS", `Something is already at ${target.publicPath(target.path)}`);
      }
      if (!recursive) await requireParent(target);
      await target.provider.mkdir(target.path, { recursive });
      watchers.changed(target.provider, target.path);
    },
    async remove(path: string, options: RemoveOptions = {}): Promise<void> {
      const recursive = booleanOption(checkedOptions(options, ["recursive", "coordinated"], "remove").recursive, "recursive", false);
      rejectCoordination(options);
      const target = resolve(path);
      const info = await find(target);
      if (!info) return;
      if (info.type === "directory" && !recursive && (await target.provider.listEntries(target.path)).length) {
        throw new SparkError("E_NOT_EMPTY", "Directory is not empty; pass recursive: true");
      }
      await target.provider.remove(target.path);
      watchers.changed(target.provider, target.path);
    },
    async copy(source: string, destination: string, options: CopyMoveOptions = {}): Promise<void> {
      await transfer("copy", source, destination, options);
    },
    async move(source: string, destination: string, options: CopyMoveOptions = {}): Promise<void> {
      await transfer("move", source, destination, options);
    },
    async trash(path: string, options: TrashOptions = {}): Promise<void> {
      const { expectedIdentity } = checkedOptions(options, ["expectedIdentity"], "trash");
      if (expectedIdentity !== undefined && (typeof expectedIdentity !== "string" || !expectedIdentity)) invalid("Expected a file identity from stat");
      const target = resolve(path);
      const info = await target.provider.stat(target.path);
      if (expectedIdentity !== undefined && info.identity !== expectedIdentity) {
        throw new SparkError("E_BUSY", "The file changed since its identity was read");
      }
      await target.provider.trash(target.path);
      watchers.changed(target.provider, target.path);
    },
    async watch(path: string, listener: (path: string) => void, options: WatchOptions = {}): Promise<AsyncRegistration> {
      const recursive = booleanOption(checkedOptions(options, ["recursive"], "recursive").recursive, "recursive", false);
      if (typeof listener !== "function") invalid("Expected a watch listener");
      const target = resolve(path);
      const reported = target.publicPath(target.path);
      return watchers.watch(target.provider, target.path, recursive, () => listener(reported));
    },
    openFile,
    readChunks(path: string, options: ReadChunksOptions = {}): AsyncGenerator<Uint8Array> {
      checkedOptions(options, ["offset", "chunkSize", "signal"], "readChunks");
      return iterateFile(() => openFile(path), options);
    },
    async writeChunks(
      path: string,
      chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
      options: WriteChunksOptions = {},
    ): Promise<number> {
      const { mode = "write", signal } = checkedOptions(options, ["mode", "signal"], "writeChunks");
      if (mode !== "write" && mode !== "createNew") invalid("Streaming writes require write or createNew mode");
      return writeFileChunks(() => openFile(path, { mode }), chunks, signal);
    },
    async scanFiles(paths: readonly string[], options: FileScanOptions = {}): Promise<FileScanResult> {
      if (!Array.isArray(paths)) invalid("Expected scan paths");
      return scan(paths.map(resolve), options);
    },
  };
}
