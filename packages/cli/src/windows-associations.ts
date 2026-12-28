import { createHash } from "node:crypto";
import path from "node:path";
import { existsSync, rmSync } from "node:fs";
import { run } from "./commands.ts";
import { readAppConfig, readJson, stateFile, writeJson } from "./project.ts";
const knownTypes: Record<string, string[]> = { "public.plain-text": ["txt"], "public.text": ["txt"], "public.json": ["json"], "public.html": ["html", "htm"], "net.daringfireball.markdown": ["md", "markdown"], "public.png": ["png"], "public.jpeg": ["jpg", "jpeg"], "com.adobe.pdf": ["pdf"] };
/** Content types that stand for every file. */
const anyFile = ["public.item", "public.data", "public.content"];

export type WindowsFileType = { name: string; extensions: string[] };
/** The file types an app opens, by the extensions Windows knows them by. */
export function windowsFileTypes(expo: any): { fileTypes: WindowsFileType[]; opensAnyFile: boolean } {
  let opensAnyFile = false;
  const fileTypes: WindowsFileType[] = [];
  for (const type of expo.extra?.spark?.documentTypes ?? []) {
    const any = !type.extensions && type.contentTypes?.some((uti: string) => anyFile.includes(uti));
    opensAnyFile ||= any;
    const names: string[] = type.extensions ?? type.contentTypes?.flatMap((uti: string) => knownTypes[uti] ?? []) ?? [];
    if (!names.length && !any) throw new Error(`Add extensions to document type ${type.name} for Windows; its UTIs have no known extension mapping`);
    for (const name of names) if (typeof name !== "string" || !/^[a-z0-9][a-z0-9_-]{0,30}$/i.test(name)) throw new Error("Document extensions must be simple names without a dot");
    if (names.length) fileTypes.push({ name: type.name, extensions: [...new Set(names.map(name => name.toLowerCase()))] });
  }
  return { fileTypes, opensAnyFile };
}
export function windowsSchemes(expo: any): string[] {
  const schemes = [...new Set<string>(expo.scheme === undefined ? [] : Array.isArray(expo.scheme) ? expo.scheme : [expo.scheme])];
  for (const scheme of schemes) if (!/^[a-z][a-z0-9+.-]*$/i.test(scheme)) throw new Error("Invalid association scheme");
  return schemes;
}
export function associationPlan(expo: any, executable: string) {
  const project = expo.extra?.spark?.projectId;
  if (typeof project !== "string" || !project) throw new Error("Windows associations require project identity");
  const appId = `Spark.${createHash("sha256").update(project).digest("hex")}`;
  const protocols = windowsSchemes(expo), extensions = windowsFileTypes(expo).fileTypes.flatMap(type => type.extensions);
  if (!path.win32.isAbsolute(executable) || /["\r\n\0]/.test(executable)) throw new Error("Association executable must be an absolute Windows path");
  return { appId, name: expo.name, executable, protocols, extensions: [...new Set(extensions)] };
}
export async function registerWindowsAssociations(root: string, app: string) {
  const expo = readAppConfig(root).expo;
  const plan = associationPlan(expo, path.join(app, "MyApp.exe"));
  const file = stateFile(root, "windows-associations.json"), pending = `${file}.pending`;
  const previous = existsSync(file) ? readJson(file) : undefined;
  // Keep the last successful plan until registration and stale-entry cleanup succeed.
  writeJson(pending, { ...plan, previous });
  try {
    await run(root, ["pwsh.exe", "-NoProfile", "-File", path.join(import.meta.dirname, "windows-associations.ps1"), "-PlanFile", pending], { capture: true });
    writeJson(file, plan);
  } finally { rmSync(pending, { force: true }); }
}
