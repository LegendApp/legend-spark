import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { packageApp } from "../packages/cli/src/package.ts";
import { runtimeFor, VERSION, writeJson, type Runtime } from "../packages/cli/src/project.ts";
import { readRuntime } from "../packages/cli/src/local.ts";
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
  windows: { publisher: "Example Company" },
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

test("Windows installer settings are unavailable", () => {
  expect(() => toExpo({ ...config, windows: { installer: {} } })).toThrow(/installer/);
});

test("Windows packaging stops before building or requesting macOS credentials", async () => {
  writeJson(path.join(root, "desktop.config.json"), config);
  await expect(packageApp(root)).rejects.toThrow("Windows installers are unavailable");
});
