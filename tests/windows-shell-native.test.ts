import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const programs = path.join(import.meta.dirname, "windows-shell");
const headers = path.resolve(import.meta.dirname, "../packages/windows-shell/windows/SparkWindowsShell");
const windows = process.platform === "win32";

/** On Windows, run this from a Visual Studio command prompt. Only `key-match` needs nothing of Windows. */
test.for(["key-match", "key-characters", "text-language", "text-fields", "fill-client", "fixed-version"])("Windows shell: %s", (name, { skip }) => {
  skip(!windows && !(name === "key-match" && process.platform === "darwin"));
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-windows-shell-"));
  try {
    const source = path.join(programs, `${name}.cpp`), output = path.join(directory, "test.exe");
    if (windows) execFileSync("cl.exe", ["/nologo", "/std:c++20", "/EHsc", "/W4", "/WX", "/DUNICODE", "/D_UNICODE", "/DNOMINMAX", "/DWIN32_LEAN_AND_MEAN", "/utf-8", `/I${headers}`, source, `/Fe:${output}`, "/link", "windowsapp.lib", "user32.lib"], { cwd: directory });
    else execFileSync("clang++", ["-std=c++20", "-Wall", "-Wextra", "-Werror", `-I${headers}`, source, "-o", output]);
    expect(execFileSync(output, { encoding: "utf8" })).toMatch(/^(\d+) of \1 checks passed\s*$/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
