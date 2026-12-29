import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { artifactHash, byteHash, releaseMapName } from "../packages/cli/src/artifacts.ts";
import { packageApp } from "../packages/cli/src/package.ts";
import { runtimeFor, VERSION, writeJson, type Runtime } from "../packages/cli/src/project.ts";
import { readRuntime } from "../packages/cli/src/local.ts";
import { commandFile, installerFacts, installerScript } from "../packages/cli/src/windows-installer.ts";
import { completeWindowsApp, copyWindowsProduct, readWindowsBinary, replaceWindowsBuild, windowsFileName, windowsIcon, windowsResources, windowsSourcePathEnvironment, windowsVersion } from "../packages/cli/src/windows-release.ts";
import { windowsIconFile } from "../packages/cli/src/project.ts";
const { toExpo } = require("../packages/config-plugin/config.cjs");

let root: string;
beforeEach(() => { root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "spark-windows-release-"))); vi.stubEnv("CI", ""); vi.stubEnv("SPARK_WINDOWS_ARCH", "arm64"); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

/** A program or library with one section that holds the tables of what it imports. */
function binary(file: string, { arch = "arm64", imports = [], delayed = [] }: { arch?: "arm64" | "x64"; imports?: string[]; delayed?: string[] } = {}) {
  const bytes = Buffer.alloc(4096), start = 0x80, optional = start + 24, address = 0x1000, raw = 0x400;
  bytes.write("MZ", 0, "latin1"); bytes.writeUInt32LE(start, 60); bytes.write("PE\0\0", start, "latin1");
  bytes.writeUInt16LE(arch === "arm64" ? 0xaa64 : 0x8664, start + 4); bytes.writeUInt16LE(1, start + 6); bytes.writeUInt16LE(240, start + 20);
  bytes.writeUInt16LE(0x20b, optional); bytes.writeUInt32LE(16, optional + 108);
  const section = optional + 240;
  bytes.writeUInt32LE(0xc00, section + 8); bytes.writeUInt32LE(address, section + 12); bytes.writeUInt32LE(0xc00, section + 16); bytes.writeUInt32LE(raw, section + 20);
  let text = 0x600;
  for (const [index, table, length, name, names] of [[1, 0, 20, 12, imports], [13, 0x300, 32, 4, delayed]] as const) {
    if (!names.length) continue;
    bytes.writeUInt32LE(address + table, optional + 112 + index * 8);
    names.forEach((library, at) => {
      bytes.writeUInt32LE(address + text, raw + table + at * length + name);
      text += bytes.write(`${library}\0`, raw + text, "latin1");
    });
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

const config = {
  name: 'Köln {Notes}, "100%"', version: "1.4.0-beta.2", projectId: "com.example.notes", platforms: ["windows"], scheme: "example-notes",
  documentTypes: [{ name: "Text", contentTypes: ["public.plain-text"] }, { name: "Example's Note", contentTypes: ["com.example.note"], extensions: ["ExNote"] }],
  helpers: { notes: { "windows-arm64": { directory: "tools", executable: "bin/notes.exe" } }, simple: "tools/simple.exe" },
  windows: { publisher: "Example Company", installer: { languages: ["en", "pt-BR"], commandLineTools: ["notes", "simple"] } },
};

test("compiled code names no folder of whoever builds it", () => {
  expect(windowsSourcePathEnvironment("D:\\work\\my app\\", { _CL_: "/W4" }, "C:\\Users\\sam")).toEqual({
    _CL_: '/W4 /FS "/d1trimfile:D:\\work\\my app\\\\" "/d1trimfile:C:\\Users\\sam\\.nuget\\packages\\\\" "/d1trimfile:C:\\Users\\sam\\\\"',
    _LINK_: "/PDBALTPATH:%_PDB%",
  });
});

test("names and versions fit what Windows allows", () => {
  expect(windowsFileName("AC/DC: Live?")).toBe("AC-DC- Live-");
  expect(windowsFileName("Dr. No. ")).toBe("Dr. No");
  for (const name of ["...", "con", "LPT1.app"]) expect(() => windowsFileName(name)).toThrow("Windows cannot name");
  expect(windowsVersion("1.4.0-beta.2")).toEqual([1, 4, 0, 0]);
  expect(windowsVersion("next")).toEqual([0, 0, 0, 0]);
  expect(() => windowsVersion("2026.70000")).toThrow("65535");
});

test("the program carries the app's icon in all sizes, its name and its version", async () => {
  const icon = path.resolve("packages/cli/templates/windows/assets/icon.png"), app = path.resolve(".");
  const bytes = await windowsIcon(app, icon);
  expect(bytes.readUInt16LE(2)).toBe(1);
  const sizes = Array.from({ length: bytes.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + index * 16, png = bytes.subarray(bytes.readUInt32LE(entry + 12), bytes.readUInt32LE(entry + 12) + bytes.readUInt32LE(entry + 8));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16) % 256).toBe(bytes.readUInt8(entry));
    return png.readUInt32BE(16);
  });
  expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  const { expo } = toExpo(config);
  const script = windowsResources(expo, { icon: true });
  expect(script).toContain('ICON "release.ico"');
  expect(script).toContain("FILEVERSION 1,4,0,0");
  expect(script).toContain('VALUE "FileDescription", "Köln {Notes}, ""100%"""');
  expect(script).toContain('VALUE "CompanyName", "Example Company"');
  expect(windowsIconFile(root, {})).toBeUndefined();
  expect(() => windowsIconFile(root, { icon: "missing.png" })).toThrow("missing.png");
}, 30_000); // Resizes nine pictures in JavaScript.

test("a release gets the C++ runtime it needs and reports what another PC would miss", () => {
  const app = path.join(root, "app"), runtime = path.join(root, "runtime"), system = path.join(root, "system");
  binary(path.join(app, "App.exe"), { imports: ["KERNEL32.dll", "own.dll", "api-ms-win-core-file-l1-1-0.dll"], delayed: ["VCRUNTIME140.dll"] });
  binary(path.join(app, "own.dll"));
  const learning = "Microsoft.Windows.AI.MachineLearning.dll";
  binary(path.join(app, learning), { imports: ["onnxruntime.dll"] });
  binary(path.join(app, "onnxruntime.dll"), { imports: ["DirectML.dll"] });
  binary(path.join(app, "DirectML.dll"));
  binary(path.join(app, "Helpers/tool.exe"), { arch: "x64", imports: ["its-own-business.dll"] });
  binary(path.join(system, "KERNEL32.dll"));
  // The runtime's files need each other, and a developer's PC has them in the system folder.
  binary(path.join(runtime, "VCRUNTIME140.dll"), { imports: ["msvcp140.dll"] });
  binary(path.join(runtime, "msvcp140.dll"));
  binary(path.join(system, "VCRUNTIME140_1.dll"));
  expect(readWindowsBinary(path.join(app, "App.exe"))).toEqual({ arch: "arm64", imports: ["KERNEL32.dll", "own.dll", "api-ms-win-core-file-l1-1-0.dll", "VCRUNTIME140.dll"] });
  completeWindowsApp(app, "arm64", { runtime, system });
  expect(readdirSync(app).map(name => name.toLowerCase()).sort()).toEqual(["app.exe", "helpers", "msvcp140.dll", "own.dll", "vcruntime140.dll"]);
  // A module that names the classes gets the library and what it needs.
  binary(path.join(app, learning), { imports: ["onnxruntime.dll"] });
  binary(path.join(app, "onnxruntime.dll"));
  writeFileSync(path.join(app, "own.dll"), Buffer.concat([readFileSync(path.join(app, "own.dll")), Buffer.from("Microsoft.Windows.AI.MachineLearning.Model", "utf16le")]));
  completeWindowsApp(app, "arm64", { runtime, system });
  expect(existsSync(path.join(app, learning)) && existsSync(path.join(app, "onnxruntime.dll"))).toBe(true);
  binary(path.join(app, "module.dll"), { imports: ["VCRUNTIME140_1.dll", "missing.dll", "onnxruntime.dll"] });
  binary(path.join(app, "wrong.dll"), { arch: "x64" });
  binary(path.join(app, "onnxruntime.dll"));
  expect(() => completeWindowsApp(app, "arm64", { runtime, system })).toThrow("- module.dll needs VCRUNTIME140_1.dll\n- module.dll needs missing.dll\n- wrong.dll is for another processor");
  expect(existsSync(path.join(app, "onnxruntime.dll"))).toBe(true);
  writeFileSync(path.join(app, "text.dll"), "not a library".padEnd(200));
  expect(() => readWindowsBinary(path.join(app, "text.dll"))).toThrow("Not a Windows program");
});

test("a finished build takes the app's name, leaves out debug files and replaces the last one", async () => {
  const product = path.join(root, "product"), target = path.join(root, "products/release"), staging = `${target}.staging`;
  for (const file of ["MyApp.exe", "MyApp.pri", "MyApp.pdb", "module.dll", "module.lib", "Assets/data.map.txt"]) {
    mkdirSync(path.dirname(path.join(product, file)), { recursive: true });
    writeFileSync(path.join(product, file), file);
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(path.join(target, "stale"), "");
  copyWindowsProduct(product, path.join(staging, "Notes"), "Notes");
  await replaceWindowsBuild(staging, target, "Notes");
  expect((readdirSync(target, { recursive: true }) as string[]).sort()).toEqual(["Notes", "Notes/Assets", "Notes/Assets/data.map.txt", "Notes/Notes.exe", "Notes/Notes.pri", "Notes/module.dll"]);
  expect(readdirSync(path.dirname(target))).toEqual(["release"]);
  const runtime: Runtime = { schema: 1, framework: VERSION, platform: "windows", arch: "arm64", mode: "release", fingerprint: "a", modules: {} };
  writeJson(path.join(target, "Notes/spark-runtime.json"), runtime);
  expect(readRuntime(path.join(target, "Notes"))?.mode).toBe("release");
});

test("a changed icon makes a new Windows release, not a new development build", () => {
  writeJson(path.join(root, "package.json"), { name: "app", dependencies: {} });
  writeJson(path.join(root, "app.json"), { expo: { name: "App", platforms: ["windows"], icon: "icon.png" } });
  writeFileSync(path.join(root, "icon.png"), "one");
  const before = ["dev", "release"].map(mode => runtimeFor(root, [], mode).fingerprint);
  writeFileSync(path.join(root, "icon.png"), "two");
  const after = ["dev", "release"].map(mode => runtimeFor(root, [], mode).fingerprint);
  expect(after[0]).toBe(before[0]);
  expect(after[1]).not.toBe(before[1]);
});

test("the installer says what the configuration says", () => {
  const facts = installerFacts(toExpo(config).expo, "arm64");
  expect(facts).toMatchObject({
    program: "Köln {Notes}, -100%-.exe", publisher: "Example Company", schemes: ["example-notes"], opensAnyFile: false,
    fileTypes: [{ name: "Text", extensions: ["txt"] }, { name: "Example's Note", extensions: ["exnote"] }],
    commands: [{ name: "notes", program: "Helpers\\notes.helper\\bin\\notes.exe" }, { name: "simple", program: "Helpers\\simple.exe" }],
  });
  const script = installerScript(facts, { arch: "arm64", icon: true });
  for (const line of [
    "AppId=com.example.notes", 'AppName=Köln {{Notes}, ""100%""', "VersionInfoVersion=1.4.0.0", "ArchitecturesAllowed=arm64", "AppPublisher=Example Company",
    'Name: "ptBR"; MessagesFile: "compiler:Languages\\BrazilianPortuguese.isl"', 'Source: "bin\\notes.cmd"; DestDir: "{app}\\bin"; Flags: ignoreversion',
    'Root: "HKCU"; Subkey: "Software\\Classes\\.exnote\\OpenWithProgids"; ValueType: "string"; ValueName: "com.example.notes.2"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty',
    'Root: "HKCU"; Subkey: "Software\\Classes\\example-notes"; ValueType: "string"; ValueName: "URL Protocol"; ValueData: ""',
    "  CredentialPrefix = 'Spark/17:com.example.notes/';", "  HasCommands = True;",
  ]) expect(script).toContain(`${line}\n`);
  const protocol = script.split("\n").filter(line => line.includes("Software\\Classes\\example-notes"));
  expect(protocol.some(line => line.includes("SparkOwner"))).toBe(true);
  expect(protocol.every(line => !line.includes("uninsdelete"))).toBe(true);
  expect(script).toContain('{cm:LaunchProgram,Köln {{Notes%7d%2c ""100%25""}');
  // Windows would offer the app for every file without this list.
  expect(script).toContain("SupportedTypes");
  expect(installerScript(facts, { arch: "x64", icon: false })).toContain("ArchitecturesAllowed=x64compatible\n");
  expect(commandFile("Helpers\\simple.exe")).toBe('@"%~dp0..\\app\\Helpers\\simple.exe" %*\r\n');

  const any = installerFacts(toExpo({ ...config, documentTypes: [{ name: "Any", contentTypes: ["public.data"] }] }).expo, "arm64");
  expect(any).toMatchObject({ opensAnyFile: true, fileTypes: [] });
  expect(installerScript(any, { arch: "arm64", icon: false })).not.toContain("SupportedTypes");
});

test("installer settings fail before a build", () => {
  const facts = (windows: object, more: object = {}) => installerFacts(toExpo({ ...config, ...more, windows }).expo, "x64");
  expect(() => facts({ installer: { languages: ["xx"] } })).toThrow('don\'t speak "xx"');
  expect(() => facts({ installer: { commandLineTools: ["notes"] } })).toThrow("no helper for windows-x64");
  expect(() => facts({ installer: { commandLineTools: ["unknown"] } })).toThrow("not in helpers");
  expect(() => facts({ icons: "typo" })).toThrow("Unknown windows field");
  expect(() => facts({}, { documentTypes: [{ name: "Odd", contentTypes: ["com.example.odd"] }] })).toThrow("Add extensions");
  expect(() => facts({}, { documentTypes: [{ name: "Odd", contentTypes: ["com.example.odd"], extensions: [".odd"] }] })).toThrow("without a dot");
  expect(facts({}).languages).toEqual(["en"]);
});

test("packaging writes one unsigned installer, keeps the map private and reuses finished work", async () => {
  writeJson(path.join(root, "package.json"), { name: "app", dependencies: {} });
  writeJson(path.join(root, "app.json"), { expo: { name: "Notes", slug: "notes", version: "1.0.0", platforms: ["windows"], extra: { spark: { projectId: "notes" } } } });
  const app = path.join(root, ".spark/products/windows-arm64/release/Notes"), map = path.join(path.dirname(app), releaseMapName);
  binary(path.join(app, "Notes.exe"));
  writeFileSync(map, "{}");
  const runtime: Runtime = { schema: 1, framework: VERSION, platform: "windows", arch: "arm64", mode: "release", fingerprint: "a", modules: {} };
  let made = 0;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const dependencies = {
    run: async () => "", credentials: async () => { throw new Error("Windows needs no credentials"); }, wait: async () => {},
    build: async () => ({ app, runtime, releaseArtifacts: { appHash: artifactHash(app), mapHash: byteHash(readFileSync(map)) } }),
    makeInstaller: async (_root: string, _app: string, folder: string, name: string) => {
      made++;
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, `${name}.exe`), "installer");
      return path.join(folder, `${name}.exe`);
    },
  };
  const output = path.join(root, "dist/notes-1.0.0-arm64-setup.exe");
  try {
    for (let run = 0; run < 2; run++) expect(await packageApp(root, {}, dependencies)).toEqual({ pending: false, output });
    expect(made).toBe(1);
    expect(log.mock.calls.flat().join("\n")).toContain("not signed");
    expect(readdirSync(path.join(root, "dist"))).toEqual(["notes-1.0.0-arm64-setup.exe"]);
    // Something else at the output is made again, and so is a changed app.
    writeFileSync(output, "changed");
    await packageApp(root, {}, dependencies);
    expect(readFileSync(output, "utf8")).toBe("installer");
    writeFileSync(path.join(app, "notes.txt"), os.homedir());
    await expect(packageApp(root, {}, dependencies)).rejects.toThrow("home folder");
    expect(made).toBe(2);
    await expect(packageApp(root, { submissionId: "12345678-1234-1234-1234-123456789abc" }, dependencies)).rejects.toThrow("aren't notarized");
  } finally { log.mockRestore(); }
});
