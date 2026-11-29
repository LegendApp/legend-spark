import { expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, cpSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { packAudio } from "../scripts/prepare-audio.ts";
import { packArchive } from "../packages/cli/src/pack-archive.ts";
const { parsePatch, applyPatch, reversePatch } = createRequire(import.meta.url)("diff");
test("distributed audio archives apply the exact workspace delta and verify upstream integrity", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-audio-package-"));
  try {
    const actual = path.resolve(import.meta.dirname, "..");
    const patch = readFileSync(path.join(actual, "patches/workspace/expo-audio@55.0.18.patch"), "utf8");
    const stage = path.join(root, "upstream"), cache = path.join(root, ".spark/vendor/audio"), output = path.join(root, "output");
    mkdirSync(cache, { recursive: true }); mkdirSync(path.join(root, "patches/workspace"), { recursive: true });
    const expected = new Map<string, string>();
    for (const file of parsePatch(patch)) {
      const relative = file.newFileName.replace(/^b\//, ""), installed = readFileSync(path.join(actual, "node_modules/expo-audio", relative), "utf8");
      const reversed = applyPatch(installed, reversePatch(file));
      const original = reversed === false ? installed : reversed;
      const patched = applyPatch(original, file); expect(patched).not.toBe(false); expected.set(relative, patched);
      const target = path.join(stage, relative); mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, original);
    }
    const archive = path.join(cache, "upstream.tgz"); await packArchive(stage, archive);
    const pinnedBytes = readFileSync(archive);
    const integrity = `sha512-${createHash("sha512").update(pinnedBytes).digest("base64")}`;
    writeFileSync(path.join(root, "patches/workspace/upstream.json"), JSON.stringify({ "expo-audio": { version: "55.0.18", integrity } }));
    writeFileSync(path.join(root, "patches/workspace/expo-audio@55.0.18.patch"), patch);
    cpSync(path.join(actual, "patches/licenses"), path.join(root, "patches/licenses"), { recursive: true });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("invalid")).mockResolvedValueOnce(new Response(pinnedBytes));
    vi.stubGlobal("fetch", fetchMock);
    const manifest = await packAudio(root, output); const packed = path.join(output, manifest["expo-audio"]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(execFileSync("tar", ["-tzf", packed], { encoding: "utf8" })).not.toContain("package/.spark/");
    for (const file of ["LICENSE", "LICENSE.provenance"]) expect(execFileSync("tar", ["-xOf", packed, `package/${file}`], { encoding: "utf8" })).toBe(readFileSync(path.join(actual, "patches/licenses/expo-audio", file), "utf8"));
    const metadata = JSON.parse(execFileSync("tar", ["-xOf", packed, "package/package.json"], { encoding: "utf8" }));
    expect(metadata.spark).toMatchObject({ sdk: true, upstreamIntegrity: integrity, patchHash: expect.stringMatching(/^[a-f0-9]{64}$/) });
    for (const [relative, value] of expected) {
      const actual = execFileSync("tar", ["-xOf", packed, `package/${relative}`], { encoding: "utf8" });
      if (relative === "package.json") { const actualPackage = JSON.parse(actual), expectedPackage = JSON.parse(value); delete actualPackage.spark; delete expectedPackage.spark; expect(actualPackage).toEqual(expectedPackage); }
      else expect(actual).toBe(value);
    }
    const stageDir = path.join(cache, "stage"), failedOutput = path.join(root, "failed-output");
    rmSync(stageDir, { recursive: true, force: true });
    writeFileSync(archive, "invalid");
    await expect(packAudio(root, failedOutput)).rejects.toThrow("Integrity mismatch: expo-audio");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(existsSync(archive)).toBe(false);
    expect(existsSync(stageDir)).toBe(false);

    const retryOutput = path.join(root, "retry-output");
    const retried = await packAudio(root, retryOutput), retriedArchive = path.join(retryOutput, retried["expo-audio"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(readFileSync(archive)).toEqual(pinnedBytes);
    const retriedMetadata = JSON.parse(execFileSync("tar", ["-xOf", retriedArchive, "package/package.json"], { encoding: "utf8" }));
    expect(retriedMetadata).toEqual(metadata);
  } finally { vi.unstubAllGlobals(); rmSync(root, { recursive: true, force: true }); }
}, 60_000); // Packs and extracts real archives with tar: under a second locally, up to 2.4 s on a loaded CI runner.
