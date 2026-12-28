import { NativeEventEmitter, Platform } from "react-native";
import { nativeBytes } from "@legendapp/spark-desktop-app/src/contracts/native-buffer";
import { SparkError, asyncRegistration, type AsyncRegistration, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
export type { AsyncRegistration } from "@legendapp/spark-desktop-app/src/contracts";
import { absolute, booleanOption, call as nativeCall, checkedOptions, featureAvailability, native, requireFeature } from "./native";
export { getFileSystemAvailability } from "./native";
import { createFileHandle, iterateFile, writeFileChunks, type FileMode, type ReadChunksOptions } from "./handles";
export { FileCleanupError } from "./handles";
export type { FileHandle, FileMode, ReadChunksOptions } from "./handles";
export interface FileInfo { type: "file" | "directory" | "symlink"; size: number; modifiedAt: number; identity?: string }
export interface DirectoryEntry { name: string; path: string }
export interface DirectoryEntryInfo extends DirectoryEntry { type: FileInfo["type"] }
export interface CreateDirectoryOptions { recursive?: boolean }
/** coordinated: true runs the operation inside an NSFileCoordinator claim (macOS; see getFileCoordinationAvailability). */
export interface CoordinatedOptions { coordinated?: boolean }
export interface RemoveOptions extends CoordinatedOptions { recursive?: boolean }
export interface CopyMoveOptions extends CoordinatedOptions { overwrite?: boolean }
export interface TrashOptions { expectedIdentity?: string }
export interface WatchOptions { recursive?: boolean }
export interface OpenFileOptions { mode?: FileMode }
export interface WriteChunksOptions { mode?: "write" | "createNew"; signal?: AbortSignal }
/** NSFileCoordinator claims for the coordinated option. Windows has no coordination service. */
export function getFileCoordinationAvailability(): Availability { return featureAvailability("coordination"); }
const isString = (value: unknown): value is string => typeof value === "string";
const isEntryName = (name: unknown): name is string => isString(name) && name.length > 0 && ![".", ".."].includes(name) && !name.includes("/") && !name.includes("\0") && (Platform.OS !== "windows" || !name.includes("\\"));
const isFileType = (type: unknown) => ["file", "directory", "symlink"].includes(type as string);
function validResponse(method: string, value: unknown): boolean {
  if (["directory", "openFile"].includes(method)) return isString(value) && value.length > 0;
  if (["readText"].includes(method)) return isString(value);
  if (method === "readBytes" || method === "readChunk") return value instanceof ArrayBuffer;
  if (method === "list") return Array.isArray(value) && value.every(isEntryName);
  if (method === "listEntries") return Array.isArray(value) && value.every(entry => !!entry && typeof entry === "object" && isEntryName(entry.name) && isFileType(entry.type));
  if (method === "stat") {
    if (!value || typeof value !== "object") return false;
    const info = value as FileInfo;
    return isFileType(info.type) && Number.isSafeInteger(info.size) && info.size >= 0 && typeof info.modifiedAt === "number" &&
      Number.isFinite(info.modifiedAt) && (info.identity === undefined || (isString(info.identity) && info.identity.length > 0));
  }
  if (method === "writeChunk") return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (method === "remove" || method === "writeTextIfUnchanged") return typeof value === "boolean";
  return value === null;
}
const call = <T = void>(method: string, args: object) => nativeCall<T>(method, args, value => validResponse(method, value));
function recursiveOption(options: { recursive?: boolean }, fallback: boolean): boolean {
  return booleanOption(checkedOptions(options, ["recursive"], "recursive").recursive, "recursive", fallback);
}
/** Validates the coordinated option; requesting coordination where it is unavailable rejects instead of running uncoordinated. */
function coordinatedOption(options: CoordinatedOptions): boolean {
  const coordinated = booleanOption(options.coordinated, "coordinated", false);
  if (coordinated) requireFeature("coordination", "File coordination");
  return coordinated;
}
function coordinated(options: CoordinatedOptions, label: string) { return coordinatedOption(checkedOptions(options, ["coordinated"], label)); }
function mutationIdentity(expected: string | undefined): string | undefined {
  if (expected === undefined) return;
  if (!isString(expected) || expected.length === 0) throw new SparkError("E_INVALID_ARGUMENT", "Expected a file identity from stat");
  if (Platform.OS !== "macos") throw new SparkError("E_UNSUPPORTED_OPTION", "File identity guards require macOS");
  return expected;
}
export async function getDirectory(kind: "data" | "cache" | "temp"): Promise<string> {
  if (!["data", "cache", "temp"].includes(kind)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid directory kind");
  const path = await call<string>("directory", { kind });
  try { return absolute(path); } catch (cause) { throw new SparkError("E_INVALID_DATA", "Invalid native directory path", { cause }); }
}
/** UTF-8. Invalid text rejects instead of inserting replacement characters. */
export async function readText(path: string, options: CoordinatedOptions = {}): Promise<string> { return call("readText", { path: absolute(path), coordinated: coordinated(options, "readText") }); }
/** Atomic replacement. Read-only volumes reject with E_READ_ONLY and full volumes with E_NO_SPACE. */
export async function writeText(path: string, text: string, options: CoordinatedOptions = {}): Promise<void> {
  if (typeof text !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected a text string");
  await call("writeText", { path: absolute(path), text, coordinated: coordinated(options, "writeText") });
}
export async function readBytes(path: string, options: CoordinatedOptions = {}): Promise<Uint8Array> { return nativeBytes(await call<ArrayBuffer>("readBytes", { path: absolute(path), coordinated: coordinated(options, "readBytes") })); }
export async function writeBytes(path: string, bytes: Uint8Array, options: CoordinatedOptions = {}): Promise<void> {
  if (!(bytes instanceof Uint8Array)) throw new SparkError("E_INVALID_ARGUMENT", "Expected Uint8Array");
  await call("writeBytes", { path: absolute(path), bytes, coordinated: coordinated(options, "writeBytes") });
}
/** Describes the link itself, without following it. modifiedAt is Unix milliseconds. On macOS regular files include an opaque identity for guarded mutations. */
export async function stat(path: string): Promise<FileInfo> { return call("stat", { path: absolute(path) }); }
export async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; } catch (error) {
    if (error instanceof SparkError && error.code === "E_NOT_FOUND") return false;
    throw error;
  }
}
/** Entries are sorted by name. Metadata is obtained explicitly with stat(entry.path). */
export async function list(path: string): Promise<DirectoryEntry[]> {
  const directory = absolute(path);
  const names = await call<string[]>("list", { path: directory });
  const separator = Platform.OS === "windows" ? "\\" : "/";
  return names.sort().map(name => ({ name, path: directory.replace(/[\\/]+$/, "") + separator + name }));
}
/** macOS. Like list, with each entry's stat type from the same native call; links are not followed. Entries removed during the listing are omitted. */
export async function listEntries(path: string): Promise<DirectoryEntryInfo[]> {
  if (Platform.OS !== "macos") throw new SparkError("E_UNSUPPORTED_PLATFORM", `Typed directory listing is not supported on ${Platform.OS}`);
  const directory = absolute(path);
  const entries = await call<{ name: string; type: FileInfo["type"] }[]>("listEntries", { path: directory });
  return entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .map(({ name, type }) => ({ name, path: directory.replace(/\/+$/, "") + "/" + name, type }));
}
export async function mkdir(path: string, options: CreateDirectoryOptions = {}): Promise<void> { await call("mkdir", { path: absolute(path), recursive: recursiveOption(options, true) }); }
/** Absence is success; deleting a nonempty directory requires recursive: true. */
export async function remove(path: string, options: RemoveOptions = {}): Promise<void> {
  checkedOptions(options, ["recursive", "coordinated"], "remove");
  await call("remove", { path: absolute(path), recursive: booleanOption(options.recursive, "recursive", false), coordinated: coordinatedOption(options) });
}
function transferOptions(options: CopyMoveOptions) {
  checkedOptions(options, ["overwrite", "coordinated"], "copy/move");
  return { overwrite: booleanOption(options.overwrite, "overwrite", false), coordinated: coordinatedOption(options) };
}
/** Copies directories recursively and preserves symlinks. An existing destination rejects unless overwrite: true. Self-transfers and overlapping source/destination paths reject. Overwrite stages beside the destination and restores the previous destination if publication fails. If backup cleanup fails after commit, the native error reports the published destination and recoverable backup path. */
export async function copy(source: string, destination: string, options: CopyMoveOptions = {}): Promise<void> {
  await call("copy", { path: absolute(source), to: absolute(destination), ...transferOptions(options) });
}
/** An existing destination rejects unless overwrite: true. Self-transfers and overlapping source/destination paths reject. Cross-volume moves copy beside the destination before deleting the source. If source cleanup fails, the destination has been published, the source may be partially removed, and the previous destination is retained at a recovery path reported by the native error. Backup cleanup failures also report the committed destination and retained backup. */
export async function move(source: string, destination: string, options: CopyMoveOptions = {}): Promise<void> {
  await call("move", { path: absolute(source), to: absolute(destination), ...transferOptions(options) });
}
let nextWatch = 0;
/** Invalidation, not an exact change log. On macOS, recursive watches also observe directories created after registration. */
export async function watch(path: string, listener: (path: string) => void, options: WatchOptions = {}): Promise<AsyncRegistration> {
  const location = absolute(path), recursive = recursiveOption(options, false);
  if (typeof listener !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected a watch listener");
  const id = `watch-${Date.now()}-${++nextWatch}`;
  let removed = false;
  const emitter = new NativeEventEmitter(native());
  const subscription = emitter.addListener("change", (event: { id: string; path: string }) => {
    if (!removed && event?.id === id && typeof event.path === "string") listener(event.path);
  });
  try { await call("watch", { path: location, id, recursive }); }
  catch (error) { subscription.remove(); throw error; }
  return asyncRegistration(() => { removed = true; subscription.remove(); }, async () => { await call("unwatch", { id }); });
}
/** read/readWrite require an existing regular file. write truncates; createNew rejects if it exists. */
export async function openFile(path: string, options: OpenFileOptions = {}) {
  checkedOptions(options, ["mode"], "openFile");
  return createFileHandle(call, absolute(path), options.mode);
}
/** Returns an iterator synchronously; option names validate now, while path/range validation occurs on first iteration. Closes on EOF, error, abort, or early loop exit. */
export function readChunks(path: string, options: ReadChunksOptions = {}): AsyncGenerator<Uint8Array> {
  checkedOptions(options, ["offset", "chunkSize", "signal"], "readChunks");
  return iterateFile(() => openFile(path), options);
}
/** Promise-based validation and IO; failure leaves a partial file, so use a temporary file + move for publication. */
export async function writeChunks(path: string, chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, options: WriteChunksOptions = {}): Promise<number> {
  checkedOptions(options, ["mode", "signal"], "writeChunks");
  if (options.mode !== undefined && options.mode !== "write" && options.mode !== "createNew") throw new SparkError("E_INVALID_ARGUMENT", "Streaming writes require write or createNew mode");
  return writeFileChunks(() => openFile(path, { mode: options.mode ?? "write" }), chunks, options.signal);
}
/** Move to the OS Trash/Recycle Bin. Never falls back to permanent deletion. */
export async function trash(path: string, options: TrashOptions = {}): Promise<void> {
  const { expectedIdentity } = checkedOptions(options, ["expectedIdentity"], "trash");
  await call("trash", { path: absolute(path), expectedIdentity: mutationIdentity(expectedIdentity) });
}

/** Reveal an existing path in Finder or Explorer. */
export async function revealInFileManager(path: string): Promise<void> { await call("reveal", { path: absolute(path) }); }
/** Compare before replacing. Detects observed changes; not an OS-wide atomic compare-and-swap. */
export async function writeTextIfUnchanged(path: string, expected: string, contents: string): Promise<{ written: boolean }> {
  if (typeof expected !== "string" || typeof contents !== "string") throw new SparkError("E_INVALID_ARGUMENT", "Expected text strings");
  return { written: await call<boolean>("writeTextIfUnchanged", { path: absolute(path), expected, text: contents }) };
}

export { scanFiles, getFileScanAvailability } from "./file-scanner";
export * from "./integration";
export type { FileScanOptions, FileScanSkipEntry, ScannedFile, FileScanProgress, FileScanBatch, FileScanResult } from "./file-scanner";
