import { expect, test } from "vitest";
import { runOk } from "./subprocess.ts";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test.skipIf(process.platform !== "darwin")("native keyboard consumption matches configured rules without waiting for JavaScript", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-keyboard-test-"));
  try {
    const root = path.resolve(import.meta.dirname, ".."), native = path.join(root, "packages/desktop-shortcuts/macos"), output = path.join(directory, "test");
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "AppKit",
      "-I", path.join(root, "tests/keyboard-consumption-headers"), "-I", path.join(root, "tests/filesystem-module-headers"), "-I", native,
      path.join(native, "keyboard-manager/RNKeyboardManager.mm"), path.join(native, "RNDesktopShortcuts.mm"), path.join(root, "tests/keyboard-consumption.native.mm"), "-o", output]);
    expect(await runOk(output, [], { timeout: 15000 })).toContain("Keyboard consumption passed");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 25000);
