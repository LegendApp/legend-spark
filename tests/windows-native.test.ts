import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const programs = path.join(import.meta.dirname, "windows-native");
const headers = ["file-system/windows/SparkFileSystem", "processes/windows/SparkProcesses"].map(name => `-I${path.resolve(import.meta.dirname, "../packages", name)}`);
const windows = process.platform === "win32";

test.for(["files", "folder-watch", "commands"])("Windows: %s", (name, { skip }) => {
  skip(!windows);
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-windows-native-"));
  try {
    const source = path.join(programs, `${name}.cpp`), output = path.join(directory, "test.exe");
    execFileSync("cl.exe", ["/nologo", "/std:c++20", "/EHsc", "/W4", "/WX", "/DUNICODE", "/D_UNICODE", "/DNOMINMAX", "/DWIN32_LEAN_AND_MEAN", "/utf-8", ...headers, source, `/Fe:${output}`, "/link", "windowsapp.lib", "user32.lib"], { cwd: directory });
    expect(execFileSync(output, { encoding: "utf8" })).toMatch(/^(\d+) of \1 checks passed\s*$/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
