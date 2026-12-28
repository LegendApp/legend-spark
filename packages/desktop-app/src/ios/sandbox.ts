import { SparkError } from "../contracts";

function unsupported(): never { throw new SparkError("E_UNSUPPORTED_PLATFORM", "App sandbox paths require iOS"); }

/**
 * The app's Documents folder. Files the user owns belong here. The Files app shows it when the app sets UIFileSharingEnabled
 * and LSSupportsOpeningDocumentsInPlace.
 */
export function getDocumentsDirectory(): string { return unsupported(); }

/** Holds what `trash` removed, each item in a folder of its own named after the time. iOS has no Trash to restore from. */
export function getTrashDirectory(): string { return unsupported(); }

/**
 * The form of a path to store, such as sandbox:/Documents/Notes.md. iOS moves the app's container on every install and
 * update, so an absolute path goes stale. Paths outside the container are returned as they are.
 */
export function toSandboxPath(_path: string): string { return unsupported(); }

/** The current absolute path for a stored one. It also repairs absolute paths stored before the container moved. */
export function fromSandboxPath(_stored: string): string { return unsupported(); }

/**
 * Whether a path from `openFileDialog` or an open request is a copy this run of the app made of something outside it.
 * Changes to a copy do not reach the original, so tell the user.
 */
export function isImportedCopy(_path: string): boolean { return unsupported(); }
