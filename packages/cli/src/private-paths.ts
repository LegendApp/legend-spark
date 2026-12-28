import { mkdtempSync, readdirSync, readFileSync, readlinkSync, lstatSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const gzip = Buffer.from([0x1f, 0x8b, 0x08]), zip = Buffer.from("PK\x03\x04");

/** The files in a folder or archive that contain a home folder: as text, as UTF-16, in links or inside compressed files. */
export function filesNamingHome(target: string, home = os.homedir()): string[] {
  if (path.dirname(home) === home) return [];
  // JavaScript and JSON double a Windows path's backslashes, and some tools write forward ones.
  const forms = [...new Set([home, home.replaceAll("\\", "\\\\"), home.replaceAll("\\", "/")])];
  const found = new Set<string>();
  // Windows ignores case in paths, and its compilers change it.
  const ignoreCase = /^[a-z]:/i.test(home);
  if (ignoreCase) forms.forEach((form, index) => { forms[index] = form.toLowerCase(); });
  const lower = (bytes: Buffer) => { for (let at = 0; at < bytes.length; at++) if (bytes[at]! >= 65 && bytes[at]! <= 90) bytes[at]! += 32; return bytes; };
  const names = (original: Buffer, bytes = ignoreCase ? lower(Buffer.from(original)) : original) => forms.some(form => (["utf8", "utf16le"] as const).some(encoding => {
    const word = Buffer.from(form, encoding);
    // "/Users/sam" isn't in "/Users/samantha".
    for (let at = bytes.indexOf(word); at >= 0; at = bytes.indexOf(word, at + 1)) {
      if (!/[\w.-]/.test(String.fromCharCode(bytes[at + word.length] ?? 0))) return true;
    }
    return false;
  }));
  const extract = (file: string, name: string) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "spark-paths-"));
    try {
      // bsdtar on macOS and Windows reads zip files too.
      const { status, stderr } = spawnSync(process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32/tar.exe") : "tar", ["-xf", file, "-C", directory], { encoding: "utf8" });
      if (status) throw new Error(`Could not look into ${name}: ${stderr}`);
      visit(directory, name);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  };
  const visit = (file: string, name: string) => {
    const stat = lstatSync(file);
    if (stat.isDirectory()) for (const entry of readdirSync(file).sort()) visit(path.join(file, entry), path.join(name, entry));
    else if (stat.isSymbolicLink()) { if (names(Buffer.from(readlinkSync(file)))) found.add(name); }
    else if (stat.isFile()) {
      const bytes = readFileSync(file);
      if (names(bytes)) found.add(name);
      if (bytes.subarray(0, 4).equals(zip)) return extract(file, name);
      if (!bytes.subarray(0, 3).equals(gzip)) return;
      const contents = gunzipSync(bytes);
      if (contents.toString("latin1", 257, 262) === "ustar") extract(file, name);
      else if (names(contents)) found.add(name);
    }
  };
  visit(target, path.basename(target));
  return [...found];
}

/** Published files must not tell who built them. */
export function assertNoHomeFolder(target: string, home?: string) {
  const found = filesNamingHome(target, home);
  if (found.length) throw new Error(`${path.basename(target)} contains your home folder's path, in ${found.length} ${found.length === 1 ? "file" : "files"}:\n${found.slice(0, 20).map(file => `- ${file}`).join("\n")}\nCompile native libraries with their source paths remapped (-ffile-prefix-map for C and C++, --remap-path-prefix for Rust) and remove the path from other files, then retry.`);
}
