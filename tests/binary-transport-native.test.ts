import { test, expect } from "vitest";
import { runOk } from "./subprocess.ts";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
// Take the headers and the framework from the same hermes-engine pod so they match.
const hermesPod = path.join(root, "examples/kitchen-sink/macos/Pods/hermes-engine/destroot");
const frameworks = path.join(hermesPod, "Library/Frameworks/macosx"), hermesHeaders = path.join(hermesPod, "include");
// Current pods ship hermesvm.framework; older builds named it hermes.framework.
const hermes = ["hermesvm", "hermes"].find(name => existsSync(path.join(frameworks, `${name}.framework/${name}`)));
const available = process.platform === "darwin" && hermes !== undefined && existsSync(path.join(hermesHeaders, "hermes/hermes.h"));
test.skipIf(!available)("actual Hermes binary binding snapshots input views, shares owned output and releases pending callbacks", async () => {
  const space = (await runOk("df", ["-k", "/System/Volumes/Data"])).trim().split("\n").at(-1)!.trim().split(/\s+/);
  if (Number(space[3]) * 1024 <= 50_000_000_000) throw Error("The 50 GB disk reserve prevents native test compilation");
  const directory = mkdtempSync(path.join(os.tmpdir(), "spark-binary-native-"));
  try {
    const binary = path.join(directory, "test"), react = path.join(root, "node_modules/react-native/ReactCommon");
    await runOk("clang++", ["-O3", "-DNDEBUG", "-std=c++20", "-mmacosx-version-min=14.0",
      path.join(root, "tests/binary-transport.native.cpp"), path.join(react, "jsi/jsi/jsi.cpp"), path.join(react, "react/bridging/LongLivedObject.cpp"),
      "-I", hermesHeaders, "-I", path.join(react, "jsi"), "-I", path.join(react, "callinvoker"), "-I", react,
      "-F", frameworks, "-framework", hermes!, `-Wl,-rpath,${frameworks}`, "-o", binary], { timeout: 15000 });
    const result = JSON.parse(await runOk(binary, [], { timeout: 15000 }));
    expect(result).toMatchObject({ checksPassed: true });
    expect(result.readMs).toHaveLength(27); expect(result.writeMs).toHaveLength(27);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 30000);
