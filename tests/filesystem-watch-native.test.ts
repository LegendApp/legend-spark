import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { runOk } from "./subprocess";

test.skipIf(process.platform !== "darwin")("recursive native watches survive missing roots, creation and replacement and stop on removal", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-watch-"));
  try {
    const binary = path.join(directory, "watch");
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "Foundation", "-framework", "CoreServices", "-I", "packages/file-system/macos",
      "packages/file-system/macos/SparkFileWatch.mm", "tests/filesystem-watch.native.mm", "-o", binary], { timeout: 30000 });
    expect(await runOk(binary, [directory], { timeout: 30000 })).toContain("Recursive watches passed");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 60000);

test.skipIf(process.platform !== "darwin")("the file-system module shares one watch id space and stops every watch on invalidate", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-watch-module-"));
  try {
    const binary = path.join(directory, "module"), files = path.join(directory, "files");
    mkdirSync(files);
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "AppKit", "-framework", "CoreServices", "-framework", "Quartz", "-framework", "QuickLookThumbnailing", "-framework", "Security", "-framework", "UniformTypeIdentifiers",
      "-I", "tests/filesystem-module-headers", "-I", "packages/file-system/macos", "packages/file-system/macos/RNDesktopFileSystem.mm", "packages/file-system/macos/SparkFileMutations.mm",
      "packages/file-system/macos/SparkFileIntegration.mm", "packages/file-system/macos/SparkFileWatch.mm", "tests/filesystem-module.native.mm", "-o", binary], { timeout: 60000 });
    expect(await runOk(binary, [files], { timeout: 30000 })).toContain("Module watches passed");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 90000);
