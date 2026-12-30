import { test, expect, vi } from "vitest";
import { applyRequiredPatch } from "../packages/config-plugin/native-patches.cjs";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

test("RNW geometry preserves the original ABI and uses the host's interface", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-geometry-"));
  const base = "node_modules/react-native-windows";
  const read = (file: string) => readFileSync(path.join(root, ".spark/windows", base, file), "utf8");
  const component = "Microsoft.ReactNative/Fabric/ComponentView.h";
  vi.stubEnv("SPARK_PLATFORM", "windows");
  try {
    for (const file of ["package.json", component]) cpSync(path.join(base, file), path.join(root, base, file));
    const prepare = () => applyRequiredPatch(root, "react-native-windows", "0.83.2");
    prepare();
    const patched = read(component);
    expect(patched).toContain("IComponentViewInterop, ::ISparkComponentGeometry>");
    expect(read("Microsoft.ReactNative.Cxx/SparkComponentGeometry.h")).toBe(readFileSync("packages/desktop-host/windows/SparkComponentGeometry.h", "utf8"));
    prepare();
    expect(read(component)).toBe(patched);
  } finally { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
});
