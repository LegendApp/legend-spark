import { Directory } from "expo-file-system";
import { Alert } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { containerPath, deviceFiles, documentsPath, isPresent } from "@legendapp/spark-desktop-app/src/ios/device";
import { importIntoDocuments } from "@legendapp/spark-desktop-app/src/ios/import";
import { baseName, isWithin, joinPath, localPath, parentPath, relocate, safeFileName } from "@legendapp/spark-desktop-app/src/ios/paths";
import { canShare, shareFile } from "@legendapp/spark-desktop-app/src/ios/share";
import type { Spec } from "./NativeFileDialog";
import { describeExtensions, matchesExtension, pickerTypes, withExtension } from "./ios-filters";

interface OpenRequest { allowedFileTypes?: string[]; canChooseDirectories: boolean; allowsMultipleSelection: boolean }
interface SaveRequest { allowedFileTypes?: string[]; directory?: string; defaultName?: string }

async function pickDirectory(): Promise<string[] | null> {
  try {
    const directory = await Directory.pickDirectoryAsync();
    return [await importIntoDocuments(localPath(directory.uri))];
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_FILE_PICKING_CANCELLED") return null;
    throw error;
  }
}

async function pickFiles(extensions: string[], multiple: boolean): Promise<string[] | null> {
  let picker: typeof import("expo-document-picker");
  try { picker = require("expo-document-picker"); }
  catch (cause) { throw new SparkError("E_MODULE_UNAVAILABLE", "Picking a file on iOS requires expo-document-picker", { cause }); }
  const result = await picker.getDocumentAsync({ type: pickerTypes(extensions), multiple, copyToCacheDirectory: true });
  if (result.canceled) return null;
  const paths: string[] = [];
  for (const { uri, name } of result.assets) if (matchesExtension(name, extensions)) paths.push(await importIntoDocuments(localPath(uri), name));
  if (paths.length) return paths;
  await new Promise<void>(resolve => {
    Alert.alert("This File Cannot Be Opened", `Choose a file that ends in ${describeExtensions(extensions)}.`, [{ text: "OK", onPress: () => resolve() }]);
  });
  return null;
}

function askForName(suggested: string): Promise<{ name: string; share: boolean } | null> {
  return new Promise(resolve => {
    const answer = (share: boolean) => (name?: string) => resolve({ name: name ?? "", share });
    Alert.prompt("Save As", "The file is saved in this app’s folder in Files.", [
      { text: "Save", isPreferred: true, onPress: answer(false) },
      ...(canShare() ? [{ text: "Save and Share…", onPress: answer(true) }] : []),
      { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
    ], "plain-text", suggested);
  });
}

function askToReplace(name: string): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(`“${name}” Already Exists`, "Replacing it removes what the old file contains.", [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Replace", style: "destructive", onPress: () => resolve(true) },
    ]);
  });
}

/** The caller writes the file after the dialog closes, so the share sheet waits up to a minute for that write. */
async function shareOnceWritten(path: string) {
  const version = async () => JSON.stringify(await deviceFiles.stat(path).catch(() => null));
  const before = await version();
  for (let attempt = 0; attempt < 240; attempt++) {
    await new Promise<void>(resolve => { setTimeout(resolve, 250); });
    if (await version() !== before) { await shareFile(path); return; }
  }
}

/** iOS has no save panel, so a file goes into the app's Documents folder, or a folder below it named by defaultPath. */
async function saveLocation({ directory, defaultName }: SaveRequest) {
  const documents = documentsPath();
  const path = directory && relocate(localPath(directory), containerPath(), isPresent);
  if (!path || !isWithin(path, documents)) return { folder: documents, name: defaultName };
  const info = await deviceFiles.stat(path).catch(() => undefined);
  if (info?.type === "directory") return { folder: path, name: defaultName };
  return { folder: parentPath(path), name: defaultName ?? baseName(path) };
}

async function save(request: SaveRequest): Promise<string | null> {
  const extensions = request.allowedFileTypes ?? [];
  const { folder, name: suggested = "Untitled" } = await saveLocation(request);
  let name = withExtension(suggested, extensions);
  for (;;) {
    const answer = await askForName(name);
    if (!answer) return null;
    name = withExtension(safeFileName(answer.name, suggested), extensions);
    const path = joinPath(folder, name);
    if (isPresent(path) && !await askToReplace(name)) continue;
    if (answer.share) void shareOnceWritten(path).catch(cause => Alert.alert("Could Not Share the File", String((cause as Error).message)));
    return path;
  }
}

/**
 * The desktop bridge's contract over the iOS document picker. Whatever is picked is copied into the app's Documents
 * folder first, because iOS ends access to the original.
 */
const dialog: Pick<Spec, "open" | "save"> = {
  async open(optionsJson) {
    const { allowedFileTypes = [], canChooseDirectories, allowsMultipleSelection } = JSON.parse(optionsJson) as OpenRequest;
    return JSON.stringify(await (canChooseDirectories ? pickDirectory() : pickFiles(allowedFileTypes, allowsMultipleSelection)));
  },
  save: async optionsJson => JSON.stringify(await save(JSON.parse(optionsJson) as SaveRequest)),
};
export default dialog as Spec;
