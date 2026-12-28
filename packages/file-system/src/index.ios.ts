import { AppState, Linking } from "react-native";
import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { cachePath, containerPath, dataPath, deviceFiles, isPresent, temporaryPath } from "@legendapp/spark-desktop-app/src/ios/device";
import { fileURL, localPath, relocate } from "@legendapp/spark-desktop-app/src/ios/paths";
import { shareFile } from "@legendapp/spark-desktop-app/src/ios/share";
import { providerLocation } from "./ios/provider";
import { createFileSystem } from "./ios/system";
export type * from "./index";
export { FileCleanupError } from "./handles";
// Bookmarks, Quick Look, icons and the other desktop integrations report themselves unavailable here.
export * from "./integration";

/** Expo's file system for the app's own files, plus any location added with registerFileProvider. */
export const {
  copy, exists, list, listEntries, mkdir, move, openFile, readBytes, readChunks, readText, remove, scanFiles, stat, trash, watch, writeBytes,
  writeChunks, writeText, writeTextIfUnchanged,
} = createFileSystem({
  device: deviceFiles,
  container: containerPath,
  isPresent,
  foreground: {
    isActive: () => AppState.currentState === "active",
    onActive: listener => { AppState.addEventListener("change", state => { if (state === "active") listener(); }); },
  },
});

export function getFileSystemAvailability(): Availability { return { available: true }; }
export function getFileScanAvailability(): Availability { return { available: true }; }
export function getFileCoordinationAvailability(): Availability { return { available: false, reason: "unsupported-platform" }; }

const directories = { data: dataPath, cache: cachePath, temp: temporaryPath };
export async function getDirectory(kind: "data" | "cache" | "temp"): Promise<string> {
  if (!Object.hasOwn(directories, kind)) throw new SparkError("E_INVALID_ARGUMENT", "Invalid directory kind");
  const path = directories[kind]();
  await deviceFiles.mkdir(path, { recursive: true });
  return path;
}

/** Opens a folder in the Files app, and a file in the share sheet. */
export async function revealInFileManager(path: string): Promise<void> {
  if (providerLocation(path)) throw new SparkError("E_UNSUPPORTED_PLATFORM", "Only files on this device can be revealed");
  const file = relocate(localPath(path), containerPath(), isPresent);
  if ((await deviceFiles.stat(file)).type === "directory") { await Linking.openURL(fileURL(file).replace(/^file:/, "shareddocuments:")); return; }
  await shareFile(file);
}
