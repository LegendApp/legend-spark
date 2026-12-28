import { containerPath, documentsPath, trashPath } from "./device";
import { fromStoredPath, toStoredPath } from "./paths";

export const getDocumentsDirectory = documentsPath;
export const getTrashDirectory = trashPath;
export const toSandboxPath = (path: string) => toStoredPath(path, containerPath());
export const fromSandboxPath = (stored: string) => fromStoredPath(stored, containerPath());
export { isImportedCopy } from "./import";
