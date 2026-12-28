import { accessSync, constants, lstatSync, statSync } from "node:fs";
import path from "node:path";
function isFile(file: string) {
  try { return statSync(file).isFile(); }
  catch (error: any) {
    // Programs from the Microsoft Store, such as PowerShell, have an alias on PATH that runs but can't be looked into.
    if (process.platform === "win32" && error.code === "EACCES") return lstatSync(file).isSymbolicLink();
    throw error;
  }
}
export function which(command: string, env: Record<string, string | undefined> = process.env): string | undefined {
  const extensions = process.platform === "win32" ? ["", ...(env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")] : [""];
  const directories = command.includes(path.sep) || path.isAbsolute(command) ? [""] : (env.PATH ?? "").split(path.delimiter);
  for (const directory of directories) {
    for (const extension of extensions) {
      const file = path.resolve(directory, command + extension);
      try { if (isFile(file)) { accessSync(file, constants.X_OK); return file; } } catch {}
    }
  }
  return undefined;
}
