import { expect, test } from "vitest";
import { runOk } from "./subprocess.ts";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test.skipIf(process.platform !== "darwin")("AppKit controls reconcile edits and preserve distinct option identities", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-controls-test-"));
  try {
    const root = path.resolve(import.meta.dirname, ".."), native = path.join(root, "packages/ui/macos"), output = path.join(directory, "test");
    const sources = ["RNSparkTextInput.mm", "native-select/RNNativeSelect.mm", "native-select/RNNativeSegmentedControl.mm", "text-input-search/RNTextInputSearch.mm", "sf-symbol/RNSFSymbol.mm", "RNSparkButton.mm", "progress/RNSparkProgressIndicator.mm", "radio-group/RNSparkRadioGroup.mm"].map(name => path.join(native, name));
    await runOk("clang++", ["-fobjc-arc", "-fblocks", "-std=c++20", "-framework", "AppKit",
      "-I", path.join(root, "tests/ui-controls-headers/React-Core"), "-I", path.join(root, "tests/ui-controls-headers/ReactCommon"), "-I", native,
      ...sources, path.join(root, "tests/ui-controls.native.mm"), "-o", output], { timeout: 60000 });
    expect(await runOk(output, [], { timeout: 15000 })).toContain("Native text control tests passed");
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 90000);
