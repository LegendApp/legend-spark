import { SparkError } from "../contracts";

function invalid(message: string): never {
  throw new SparkError("E_INVALID_ARGUMENT", message);
}

/** Collapses repeated separators, "." and "..", and drops a trailing slash. */
export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

function decodeFileURL(url: string): string {
  const match = /^file:\/\/(?:localhost)?(\/[^?#]*)$/i.exec(url);
  if (!match) return invalid("Expected a local file URL without a query or fragment");
  try { return decodeURIComponent(match[1]); }
  catch { return invalid("Expected a valid file URL"); }
}

/** An absolute path from a path or file URL. */
export function localPath(value: unknown): string {
  if (typeof value !== "string" || !value || value.includes("\0")) return invalid("Expected an absolute path or file URL");
  const path = /^file:/i.test(value) ? decodeFileURL(value) : value;
  return path.startsWith("/") ? normalizePath(path) : invalid("Expected an absolute path or file URL");
}

export const fileURL = (path: string) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;
export const joinPath = (directory: string, name: string) => (directory.endsWith("/") ? directory : `${directory}/`) + name;
export const parentPath = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf("/")));
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** True for the directory itself and everything below it. */
export function isWithin(path: string, directory: string): boolean {
  return path === directory || path.startsWith(directory === "/" ? "/" : `${directory}/`);
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** "Notes.md", then "Notes 2.md", "Notes 3.md" and so on. */
export async function uniqueName(name: string, isTaken: (name: string) => Promise<boolean>): Promise<string> {
  if (!await isTaken(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name, suffix = dot > 0 ? name.slice(dot) : "";
  for (let index = 2; ; index++) {
    const candidate = `${stem} ${index}${suffix}`;
    if (!await isTaken(candidate)) return candidate;
  }
}

/** Removes what a file name cannot hold, and never returns an empty or hidden name. */
export function safeFileName(name: string, fallback = "Untitled"): string {
  return name.replace(/[/:\0]/g, "-").replace(/^\.+/, "").trim() || fallback;
}

const containerPattern = /^.*\/Containers\/Data\/Application\/([0-9A-F-]{36})(?=\/|$)/i;
const portablePrefix = "sandbox:/";

/**
 * iOS moves the app's container when the app is installed or updated, so a stored absolute path goes stale. A path into
 * any earlier container of this app means the same file in the current one.
 *
 * A file opened from another app's folder has a path of the same form. Pass `exists` wherever such a path can arrive: an
 * earlier container is gone, so a path that still leads somewhere belongs to the other app and stays as it is.
 */
export function relocate(path: string, container: string, exists: (path: string) => boolean = () => false): string {
  const id = containerPattern.exec(path)?.[1];
  if (!id || (id !== baseName(container) && exists(path))) return path;
  return path.replace(containerPattern, () => container);
}

export function toStoredPath(path: string, container: string): string {
  const current = relocate(path, container);
  return isWithin(current, container) ? portablePrefix + current.slice(container.length + 1) : path;
}

export function fromStoredPath(stored: string, container: string): string {
  return stored.startsWith(portablePrefix) ? normalizePath(`${container}/${stored.slice(portablePrefix.length)}`) : relocate(stored, container);
}
