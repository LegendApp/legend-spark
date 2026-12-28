import { containerPath, deviceFiles, documentsPath, isPresent } from "./device";
import { baseName, isWithin, joinPath, parentPath, relocate, safeFileName, uniqueName } from "./paths";

const copies = new Set<string>();

/** Whether changes to this path miss the file the user picked or shared, because the app holds a copy of it. */
export const isImportedCopy = (path: string) => copies.has(path);

async function sameContents(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([deviceFiles.stat(a), deviceFiles.stat(b)]);
  if (first.type !== "file" || second.type !== "file" || first.size !== second.size) return false;
  const [firstBytes, secondBytes] = await Promise.all([deviceFiles.readBytes(a), deviceFiles.readBytes(b)]);
  return firstBytes.every((byte, index) => byte === secondBytes[index]);
}

/**
 * Puts a picked or received item in the app's Documents folder, where it stays readable. Access to anything outside the
 * app ends when it closes. The same file picked again returns the copy already there. The document picker hands over a
 * temporary copy whatever was picked, so one that matches a file in Documents counts as that file and not as a copy.
 */
export async function importIntoDocuments(source: string, suggestedName = baseName(source)): Promise<string> {
  const documents = documentsPath();
  const path = relocate(source, containerPath(), isPresent);
  if (isWithin(path, documents) && parentPath(path) !== joinPath(documents, "Inbox")) return path;
  const owned = isWithin(path, containerPath());
  let existing: string | undefined;
  const name = await uniqueName(safeFileName(suggestedName), async candidate => {
    const taken = joinPath(documents, candidate);
    if (!isPresent(taken)) return false;
    if (!await sameContents(path, taken)) return true;
    existing = taken;
    return false;
  });
  const destination = existing ?? joinPath(documents, name);
  if (!existing) {
    await deviceFiles.mkdir(documents, { recursive: true });
    // iOS leaves files from other apps in Inbox or a cache folder and expects the app to take them.
    await (owned ? deviceFiles.move : deviceFiles.copy)(path, destination);
  }
  if (!existing || !owned) copies.add(destination);
  return destination;
}
