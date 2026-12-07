import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const macos = path.join(root, "packages/printing/macos");

// SPARK_PRINTING_RENDER_DIR keeps the first page of each exported PDF as PNG.
test.skipIf(process.platform !== "darwin")("printing core: page setup round trips, configured print operations and real headless PDF exports", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-printing-native-"));
  const renders = process.env.SPARK_PRINTING_RENDER_DIR ?? directory;
  try {
    const binary = path.join(directory, "test"), readOnly = path.join(directory, "read-only");
    // Resolve <RNDesktopApp/...> to the real headers, as the RNDesktopApp pod does.
    symlinkSync(path.join(root, "packages/desktop-app/macos"), path.join(directory, "RNDesktopApp"));
    execFileSync("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-Wall", "-Werror", "-mmacosx-version-min=14.0", "-I", macos, "-I", directory, "-framework", "AppKit", "-framework", "PDFKit",
      path.join(root, "tests/printing.native.mm"), path.join(macos, "SparkPrinting.mm"), "-o", binary], { timeout: 60000 });
    execFileSync("hdiutil", ["create", "-quiet", "-size", "1m", "-fs", "APFS", "-volname", "SparkPrintingReadOnly", path.join(directory, "read-only.dmg")], { timeout: 30000 });
    mkdirSync(readOnly);
    execFileSync("hdiutil", ["attach", "-quiet", "-readonly", "-nobrowse", "-mountpoint", readOnly, path.join(directory, "read-only.dmg")], { timeout: 30000 });
    try { expect(execFileSync(binary, [renders, readOnly], { encoding: "utf8", timeout: 30000 })).toContain("Printing native tests passed"); }
    finally { execFileSync("hdiutil", ["detach", "-quiet", "-force", readOnly], { timeout: 30000 }); }
    expect(readdirSync(renders).filter(file => file.endsWith(".png")).sort()).toEqual(expect.arrayContaining(["native-html-page1.png", "native-text-page1.png", "native-window-page1.png"]));
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 90000);
