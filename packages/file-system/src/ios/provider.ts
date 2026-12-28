import { Platform } from "react-native";
import { SparkError, type AsyncRegistration, type Subscription } from "@legendapp/spark-desktop-app/src/contracts";
import type { FileInfo } from "../index";

export interface FileProviderEntry { name: string; type: FileInfo["type"] }

/**
 * The file operations behind `@legendapp/spark/files` for one place files can live, such as a server or a paired computer.
 * Paths are absolute, normalized POSIX paths without the scheme. Failures reject with a SparkError, such as E_NOT_FOUND.
 */
export interface FileProvider {
  /** Rejects with E_NOT_FOUND when nothing is there. modifiedAt is Unix milliseconds. */
  stat(path: string): Promise<FileInfo>;
  /** The direct children, in any order. */
  listEntries(path: string): Promise<FileProviderEntry[]>;
  /** UTF-8. Rejects invalid text. */
  readText(path: string): Promise<string>;
  /** Replaces the whole file, or leaves the old one. */
  writeText(path: string, text: string): Promise<void>;
  /** The whole file, or up to length bytes from offset. A read past the end returns no bytes. */
  readBytes(path: string, range?: { offset: number; length: number }): Promise<Uint8Array>;
  /** Replaces the whole file, or leaves the old one. */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** An existing directory is a success when recursive. */
  mkdir(path: string, options: { recursive: boolean }): Promise<void>;
  /** Removes a file or a whole directory. Spark checks for contents first. */
  remove(path: string): Promise<void>;
  /** The destination's parent exists and nothing is at the destination. */
  copy(source: string, destination: string): Promise<void>;
  /** The destination's parent exists and nothing is at the destination. */
  move(source: string, destination: string): Promise<void>;
  trash(path: string): Promise<void>;
  /** Reports changes made outside this app. Without it, Spark compares watched paths while the app is in front. */
  watch?(path: string, listener: () => void, options: { recursive: boolean }): Promise<AsyncRegistration>;
}

const providers = new Map<string, FileProvider>();

/**
 * Adds a location to `@legendapp/spark/files` on iOS: with the scheme "nas", every file API accepts and returns paths such
 * as nas:///projects/readme.md, and copy and move work between locations. One provider can own a scheme at a time.
 */
export function registerFileProvider(scheme: string, provider: FileProvider): Subscription {
  if (Platform.OS !== "ios") throw new SparkError("E_UNSUPPORTED_PLATFORM", "File providers require iOS");
  if (typeof scheme !== "string" || !/^[a-z][a-z0-9+-]*$/.test(scheme) || ["file", "sandbox"].includes(scheme)) throw new SparkError("E_INVALID_ARGUMENT", "Expected a lowercase URL scheme other than file or sandbox");
  if (!provider || typeof provider !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected a file provider");
  if (providers.has(scheme)) throw new SparkError("E_ALREADY_EXISTS", `A file provider already owns ${scheme}:`);
  providers.set(scheme, provider);
  return { remove() { if (providers.get(scheme) === provider) providers.delete(scheme); } };
}

/**
 * The provider's scheme and the rest of a path that belongs to one. Path helpers that collapse repeated slashes turn
 * nas:///a into nas:/a or /nas:/a, which mean the same.
 */
export function providerLocation(value: unknown): { scheme: string; provider: FileProvider; path: string } | undefined {
  if (typeof value !== "string") return;
  const [, scheme, path] = /^\/?([a-z][a-z0-9+-]*):(\/.*)$/s.exec(value) ?? [];
  const provider = scheme === undefined ? undefined : providers.get(scheme);
  return provider && { scheme, provider, path };
}
