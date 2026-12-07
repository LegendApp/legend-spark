import { expect, test } from "vitest";
import { runOk } from "./subprocess.ts";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test.skipIf(process.platform !== "darwin")("native sidebar configures rows on a null-oldProps mount, keeps later updates selective and fits rows in both directions", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-sidebar-test-"));
  try {
    const root = path.resolve(import.meta.dirname, ".."), native = path.join(root, "packages/ui/macos"), output = path.join(directory, "test");
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "AppKit",
      "-I", path.join(root, "tests/sidebar-updates-headers/React-Core"), "-I", path.join(root, "tests/sidebar-updates-headers/ReactCommon"), "-I", native,
      path.join(native, "sidebar/RNSidebar.mm"), path.join(root, "tests/sidebar-updates.native.mm"), "-o", output]);
    expect(await runOk(output, [], { timeout: 15000 })).toContain("Sidebar mount, selective updates and row geometry passed");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 25000);
