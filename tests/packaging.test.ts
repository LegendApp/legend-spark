import { spawnProcess } from "../packages/cli/src/process.ts";
import { expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chooseIdentity, parseIdentities, type Runner, type SigningCredentials } from "../packages/cli/src/credentials.ts";
import { artifactHash } from "../packages/cli/src/artifacts.ts";
import { packageApp } from "../packages/cli/src/package.ts";
import { appEntitlements, distributionEntitlements, signApp, signingOrder } from "../packages/cli/src/signing.ts";
import { run } from "../packages/cli/src/commands.ts";
import { nativePackages, readJson, VERSION, writeJson, type Runtime } from "../packages/cli/src/project.ts";

const fsHooks = vi.hoisted(() => ({
  afterCopy: undefined as ((source: string) => void) | undefined,
  failMapWrite: false,
  failZipReplacement: false,
}));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  function checkMapWrite(target: unknown) {
    if (fsHooks.failMapWrite && String(target).includes("jsbundle.map")) {
      throw new Error("fixture: final map write failed");
    }
  }
  return {
    ...fs,
    cpSync: (...args: Parameters<typeof fs.cpSync>) => {
      checkMapWrite(args[1]);
      fs.cpSync(...args);
      fsHooks.afterCopy?.(String(args[0]));
    },
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      const target = String(args[1]);
      if (fsHooks.failZipReplacement && target.includes("/dist/") && target.endsWith(".zip")) {
        throw new Error("fixture: ZIP replacement failed");
      }
      fs.renameSync(...args);
    },
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      checkMapWrite(args[0]);
      fs.writeFileSync(...args);
    },
  };
});

const { resolveEntitlements } = createRequire(import.meta.url)("../packages/config-plugin/entitlements.cjs");
const identity: SigningCredentials = { hash: "A".repeat(40), name: "Developer ID Application: Test Team (ABCDEFGHIJ)", teamId: "ABCDEFGHIJ", keychainProfile: "test-profile" };
const id = "12345678-1234-1234-1234-123456789abc";
function temporary() { return mkdtempSync(path.join(os.tmpdir(), "spark-package-")); }
function machO(file: string, type = 2) {
  mkdirSync(path.dirname(file), { recursive: true });
  const header = Buffer.alloc(32);
  header.writeUInt32LE(0xfeedfacf, 0);
  header.writeUInt32LE(type, 12);
  writeFileSync(file, header, { mode: 0o755 });
}
function appFixture(root: string) {
  const app = path.join(root, "Probe.app");
  machO(path.join(app, "Contents/MacOS/Probe"));
  machO(path.join(app, "Contents/Frameworks/Hermes.framework/Versions/A/Hermes"), 6);
  symlinkSync("A", path.join(app, "Contents/Frameworks/Hermes.framework/Versions/Current"));
  writeJson(path.join(app, "Contents/Info.plist"), { CFBundleIdentifier: "test.probe", CFBundleShortVersionString: "1.0.0", CFBundleVersion: "1", CFBundleExecutable: "Probe", CFBundlePackageType: "APPL" });
  mkdirSync(path.join(app, "Contents/Resources"));
  writeFileSync(path.join(app, "Contents/Resources/main.jsbundle"), Buffer.from("c61fbc03c103191f", "hex"));
  return app;
}

test("only valid Developer ID identities are selectable and team filters are enforced", () => {
  const output = `1) ${identity.hash} "${identity.name}"\n2) ${"B".repeat(40)} "Apple Development: Test (ABCDEFGHIJ)"`;
  const result = parseIdentities(output);
  expect(result).toEqual([{ hash: identity.hash, name: identity.name, teamId: identity.teamId }]);
  expect(chooseIdentity(result, identity.hash.toLowerCase())).toHaveLength(1);
  expect(() => chooseIdentity(result, undefined, "OTHERTEAM1")).toThrow("No matching");
});

test("CNG entitlements use selected modules, reject conflicts, and exclude debug privileges from distribution", () => {
  expect(resolveEntitlements({ expo: { macos: { entitlements: { groups: ["app"] } } } }, [{ spark: { entitlements: { macos: { groups: ["module"], camera: true } } } }])).toEqual({ groups: ["module", "app"], camera: true });
  expect(resolveEntitlements({}, [])).toEqual({});
  expect(() => resolveEntitlements({ macos: { entitlements: { camera: false } } }, [{ spark: { entitlements: { macos: { camera: true } } } }])).toThrow("Conflicting");
  for (const value of [true, "true", 1]) expect(() => distributionEntitlements({ "com.apple.security.get-task-allow": value })).toThrow("absent or false");
  expect(() => distributionEntitlements({ groups: "$(AppIdentifierPrefix)app" })).toThrow("resolved values");
});

test("packaging entitlements follow the release binary even when the last generated graph was a dev superset", () => {
  const root = temporary();
  try {
    writeJson(path.join(root, "package.json"), { name: "test", dependencies: { used: "1.0.0", unused: "1.0.0" } });
    writeJson(path.join(root, "app.json"), { expo: {} });
    for (const name of ["used", "unused"]) writeJson(path.join(root, "node_modules", name, "package.json"), {
      name, version: "1.0.0", spark: { nativeModules: true, sdk: true, entitlements: { macos: { [name]: true } } },
    });
    const all = nativePackages(root);
    writeJson(path.join(root, ".spark/native-selection.json"), { included: all });
    const used = all.find((pkg) => pkg.name === "used")!;
    expect(appEntitlements(root, { used: used.signature })).toEqual({ used: true });
    expect(() => appEntitlements(root, { used: "stale" })).toThrow("changed after");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test.skipIf(process.platform !== "darwin")("noninteractive package preflight reports missing credentials before building", async () => {
  const root = temporary();
  try {
    writeJson(path.join(root, "package.json"), { name: "test" });
    writeJson(path.join(root, "app.json"), { expo: { name: "Test" } });
    const bin = path.join(root, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "security"), '#!/bin/sh\nprintf "0 valid identities found\\n"\n', { mode: 0o755 });
    const child = spawnProcess([process.execPath, path.resolve(import.meta.dirname, "../packages/cli/src/index.ts"), "package"], {
      cwd: root, env: { ...process.env, PATH: bin }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(1);
    expect(error).toContain("No matching Developer ID");
    expect(readFileSync(path.join(root, ".spark/commands.jsonl"), "utf8")).not.toContain("xcodebuild");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("signing traverses nested code inside out without following symlinks outside the bundle", async () => {
  const root = temporary();
  try {
    const app = appFixture(root);
    const helper = path.join(app, "Contents/Helpers/Worker.app");
    machO(path.join(helper, "Contents/MacOS/Worker"));
    writeJson(path.join(helper, "Contents/Info.plist"), { CFBundleExecutable: "Worker" });
    const helperBinary = path.join(app, "Contents/Helpers/backend.helper/bin/backend");
    machO(helperBinary);
    const helperLibrary = path.join(app, "Contents/Helpers/backend.helper/lib/library.dylib");
    machO(helperLibrary, 6);
    const order = signingOrder(app);
    expect(order).toContain(realpathSync(helperBinary));
    expect(order).toContain(realpathSync(helperLibrary));
    expect(order.some(item => item.endsWith("backend.helper"))).toBe(false);
    expect(order.at(-1)).toBe(realpathSync(app));
    const library = order.findIndex((item) => item.endsWith("Versions/A/Hermes"));
    const framework = order.findIndex((item) => item.endsWith("Hermes.framework"));
    expect(library).toBeLessThan(framework);
    const calls: string[][] = [];
    const execute: Runner = async (_root, args) => {
      calls.push(args);
      if (args[0] === "plutil" && args.includes("json")) return readFileSync(args.at(-1)!, "utf8");
      return "";
    };
    await signApp(root, app, identity, {}, { "Contents/Helpers/Worker.app": { "com.apple.security.app-sandbox": true } }, execute);
    const signs = calls.filter((args) => args[0] === "codesign");
    expect(signs.map((args) => args.at(-1))).toEqual(order);
    expect(signs.every((args) => !args.includes("--deep") && args.includes("--timestamp") && args.includes("runtime"))).toBe(true);
    expect(signs.find((args) => args.at(-1)!.endsWith("Versions/A/Hermes"))!.includes("--entitlements")).toBe(false);
    for (const args of signs.filter((args) => args.at(-1)!.endsWith("Worker.app") || args.at(-1)!.endsWith("MacOS/Worker"))) {
      expect(readJson(args[args.indexOf("--entitlements") + 1]!)).toEqual({ "com.apple.security.app-sandbox": true });
    }
    symlinkSync(os.tmpdir(), path.join(app, "Contents/outside"));
    expect(() => signingOrder(app)).toThrow("outside its bundle");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function harness(arch: "arm64" | "x64" = "arm64", binaryArch = arch === "x64" ? "x86_64" : "arm64") {
  const root = temporary();
  const products = path.join(root, "products");
  const source = appFixture(products);
  const map = path.join(products, "main.jsbundle.map");
  writeFileSync(map, "packaged build map");
  writeJson(path.join(root, "app.json"), { expo: { name: "Probe", slug: "probe", version: "1.0.0", macos: { bundleIdentifier: "test.probe" } } });
  writeJson(path.join(root, ".spark/native-selection.json"), { included: [] });
  const runtime: Runtime = { schema: 1, framework: VERSION, platform: "macos", arch, mode: "release", fingerprint: "test", modules: {} };
  writeJson(path.join(source, "Contents/Resources/spark-runtime.json"), runtime);
  const state = { buildMap: "packaged build map", status: "In Progress", submits: 0, upload: "", badHash: false, invalidSignature: false, uncertainSubmit: false, calls: [] as string[][] };
  const execute: Runner = async (_root, args) => {
    state.calls.push(args);
    if (args[0] === "plutil") return args.includes("json") ? readFileSync(args.at(-1)!, "utf8") : "";
    if (args[0] === "lipo") return binaryArch + "\n";
    if (args[0] === "otool") {
      const type = args.at(-1)!.endsWith("/Probe") ? "EXECUTE" : "DYLIB";
      return `Mach header\nmagic cputype cpusubtype caps filetype ncmds sizeofcmds flags\nMH_MAGIC_64 ${binaryArch.toUpperCase()} ALL 0x00 ${type} 0 0 0\n`;
    }
    if (args[0] === "codesign") {
      if (args.includes("-dvvv")) return state.invalidSignature ? "Signature=adhoc\n" : `Authority=${identity.name}\nTeamIdentifier=${identity.teamId}\nCodeDirectory flags=0x10000(runtime)\nTimestamp=Sep 10, 2026\n`;
      return "";
    }
    if (args[0] === "ditto") {
      if (args.includes("-x")) cpSync(readJson(args.at(-2)!).app, path.join(args.at(-1)!, "Probe.app"), { recursive: true, verbatimSymlinks: true });
      else writeJson(args.at(-1)!, { app: args.at(-2)! });
      return "";
    }
    if (args[1] === "notarytool") {
      if (args[2] === "submit") {
        state.submits++;
        state.upload = args[3]!;
        if (state.uncertainSubmit) throw new Error("connection lost after upload");
        return JSON.stringify({ id });
      }
      if (args[2] === "info") return JSON.stringify({ id, name: path.basename(state.upload), status: state.status });
      if (args[2] === "log") return JSON.stringify({ sha256: state.badHash ? "bad" : createHash("sha256").update(readFileSync(state.upload)).digest("hex"), issues: [] });
    }
    if (args[1] === "stapler" && args[2] === "staple") writeFileSync(path.join(args[3]!, "ticket"), "stapled");
    return "";
  };
  const dependencies = { run: execute, build: async () => ({
    app: source, runtime,
    releaseArtifacts: { appHash: artifactHash(source), mapHash: createHash("sha256").update(state.buildMap).digest("hex") },
  }), credentials: async () => identity, wait: async () => {} };
  return { root, source, map, state, dependencies, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("an app that names the builder's home folder is not signed, except on a build service", async () => {
  const h = harness();
  try {
    writeFileSync(path.join(h.source, "Contents/Resources/library.txt"), `${os.homedir()}/project/library.cpp`);
    vi.stubEnv("CI", "");
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("Contents/Resources/library.txt");
    expect(h.state.calls.some(args => args[0] === "codesign" || args[1] === "notarytool")).toBe(false);
    vi.stubEnv("CI", "true");
    expect((await packageApp(h.root, { waitMs: 0 }, h.dependencies)).pending).toBe(true);
  } finally { vi.unstubAllEnvs(); h.cleanup(); }
});

test("pending notarization resumes without resubmission and verifies the extracted final archive", async () => {
  const h = harness();
  try {
    const original = artifactHash(h.source);
    expect((await packageApp(h.root, { waitMs: 0 }, h.dependencies)).pending).toBe(true);
    expect(existsSync(path.join(h.root, "dist"))).toBe(false);
    h.state.status = "Accepted";
    const result = await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    expect(result.pending).toBe(false);
    expect(h.state.submits).toBe(1);
    expect(artifactHash(h.source)).toBe(original);
    expect(h.state.calls.some((args) => args[0] === "spctl" && args.at(-1)!.includes("verify-archive"))).toBe(true);
    expect(existsSync(path.join(h.root, "dist/probe-1.0.0-arm64.zip"))).toBe(true);
    const before = h.state.calls.filter(args => args[0] === "ditto").length;
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    expect(h.state.calls.filter(args => args[0] === "ditto")).toHaveLength(before);
    expect(h.state.submits).toBe(1);
    writeFileSync(path.join(h.root, "dist/probe-1.0.0-arm64.zip"), "tampered");
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("archive changed");
  } finally { h.cleanup(); }
});

test("release packaging keeps the matching map private and removes a legacy dist map", async () => {
  const h = harness();
  try {
    expect((await packageApp(h.root, { waitMs: 0 }, h.dependencies)).pending).toBe(true);
    // A later Release build replaces the map beside the app while notarization is pending.
    writeFileSync(h.map, "next build map");
    mkdirSync(path.join(h.root, "dist"));
    writeFileSync(path.join(h.root, "dist/probe-1.0.0-arm64.jsbundle.map"), "older release map");
    h.state.status = "Accepted";
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    expect(readFileSync(path.join(path.dirname(h.state.upload), "main.jsbundle.map"), "utf8")).toBe("packaged build map");
    expect(readdirSync(path.join(h.root, "dist"))).toEqual(["probe-1.0.0-arm64.zip"]);
  } finally { h.cleanup(); }
});

test("a build generation swap after copying the app cannot stage the next build's map", async () => {
  const h = harness();
  try {
    const products = path.dirname(h.source);
    const next = path.join(h.root, "next");
    cpSync(products, next, { recursive: true, verbatimSymlinks: true });
    writeFileSync(path.join(next, "main.jsbundle.map"), "next build map");
    writeFileSync(path.join(next, "Probe.app/Contents/Resources/main.jsbundle"), "next build bundle");
    fsHooks.afterCopy = (source) => {
      if (source !== h.source) return;
      renameSync(products, path.join(h.root, "previous"));
      renameSync(next, products);
    };
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("matching JavaScript source map");
    expect(h.state.submits).toBe(0);
  } finally { fsHooks.afterCopy = undefined; h.cleanup(); }
});

test("resume restores an altered staged map only from a matching build", async () => {
  const h = harness();
  try {
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    const stagedMap = path.join(path.dirname(h.state.upload), "main.jsbundle.map");
    writeFileSync(stagedMap, "altered staged map");
    writeFileSync(h.map, "wrong build map");
    h.state.status = "Accepted";
    await expect(packageApp(h.root, {}, h.dependencies)).rejects.toThrow("matching JavaScript source map");
    expect(existsSync(path.join(h.root, "dist"))).toBe(false);
    writeFileSync(h.map, "packaged build map");
    await packageApp(h.root, {}, h.dependencies);
    expect(readFileSync(stagedMap, "utf8")).toBe("packaged build map");
    expect(h.state.submits).toBe(1);
  } finally { h.cleanup(); }
});

test("legacy notarization state replaces an unverified map using the matching build", async () => {
  const h = harness();
  try {
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    const folder = path.dirname(h.state.upload);
    const statePath = path.join(folder, "state.json");
    const legacy = readJson(statePath);
    delete legacy.mapHash;
    writeJson(statePath, legacy);
    writeFileSync(path.join(folder, "main.jsbundle.map"), "unverified legacy map");
    h.state.status = "Accepted";
    await packageApp(h.root, {}, h.dependencies);
    expect(readFileSync(path.join(folder, "main.jsbundle.map"), "utf8")).toBe("packaged build map");
    expect(h.state.submits).toBe(1);
  } finally { h.cleanup(); }
});

test("a failed final map write preserves the previous ZIP and a retry restores the pair", async () => {
  const h = harness();
  try {
    const dist = path.join(h.root, "dist");
    const output = path.join(dist, "probe-1.0.0-arm64.zip");
    mkdirSync(dist);
    writeFileSync(output, "previous ZIP");
    h.state.status = "Accepted";
    const dependencies = { ...h.dependencies, run: (async (root, args, options) => {
      const result = await h.dependencies.run(root, args, options);
      if (args[0] === "spctl" && args.at(-1)!.includes("verify-archive")) {
        rmSync(path.join(path.dirname(h.state.upload), "main.jsbundle.map"));
        fsHooks.failMapWrite = true;
      }
      return result;
    }) as Runner };
    await expect(packageApp(h.root, {}, dependencies)).rejects.toThrow("fixture: final map write failed");
    expect(readFileSync(output, "utf8")).toBe("previous ZIP");
    fsHooks.failMapWrite = false;
    await packageApp(h.root, {}, h.dependencies);
    const archive = readFileSync(output);
    const stagedMap = path.join(path.dirname(h.state.upload), "main.jsbundle.map");
    expect(readFileSync(stagedMap, "utf8")).toBe("packaged build map");
    rmSync(stagedMap);
    h.state.buildMap = "verified rebuild map for the same app";
    writeFileSync(h.map, h.state.buildMap);
    await packageApp(h.root, {}, h.dependencies);
    expect(readFileSync(stagedMap, "utf8")).toBe(h.state.buildMap);
    expect(readFileSync(output)).toEqual(archive);
    expect(readdirSync(dist)).toEqual(["probe-1.0.0-arm64.zip"]);
    expect(h.state.submits).toBe(1);
  } finally { fsHooks.failMapWrite = false; h.cleanup(); }
});

test("failed ZIP replacement preserves the previous legacy distribution pair", async () => {
  const h = harness();
  try {
    const dist = path.join(h.root, "dist");
    const output = path.join(dist, "probe-1.0.0-arm64.zip");
    const legacyMap = path.join(dist, "probe-1.0.0-arm64.jsbundle.map");
    mkdirSync(dist);
    writeFileSync(output, "previous ZIP");
    writeFileSync(legacyMap, "previous ZIP map");
    h.state.status = "Accepted";
    fsHooks.failZipReplacement = true;
    await expect(packageApp(h.root, {}, h.dependencies)).rejects.toThrow("fixture: ZIP replacement failed");
    expect(readFileSync(output, "utf8")).toBe("previous ZIP");
    expect(readFileSync(legacyMap, "utf8")).toBe("previous ZIP map");
    fsHooks.failZipReplacement = false;
    await packageApp(h.root, {}, h.dependencies);
    expect(readFileSync(output, "utf8")).not.toBe("previous ZIP");
    expect(readdirSync(dist)).toEqual(["probe-1.0.0-arm64.zip"]);
    expect(h.state.submits).toBe(1);
  } finally { fsHooks.failZipReplacement = false; h.cleanup(); }
});

test("rejected notarization and mismatched Apple archive hashes never produce a distribution archive", async () => {
  for (const status of ["Invalid", "Accepted"]) {
    const h = harness();
    try {
      h.state.status = status;
      h.state.badHash = true;
      await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow(status === "Invalid" ? "Notarization Invalid" : "archive hash");
      expect(existsSync(path.join(h.root, "dist"))).toBe(false);
      expect(h.state.calls.some((args) => args[1] === "stapler")).toBe(false);
    } finally { h.cleanup(); }
  }
});

test("an uncertain upload is not resubmitted automatically and can adopt the matching submission", async () => {
  const h = harness();
  try {
    h.state.uncertainSubmit = true;
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("connection lost");
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("unknown outcome");
    expect(h.state.submits).toBe(1);
    h.state.status = "Accepted";
    await packageApp(h.root, { submissionId: id, waitMs: 0 }, h.dependencies);
    expect(h.state.submits).toBe(1);
  } finally { h.cleanup(); }
});

test("invalid signatures and changed staged artifacts are rejected before submission or resume", async () => {
  const h = harness();
  try {
    h.state.invalidSignature = true;
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("Invalid Developer ID");
    expect(h.state.submits).toBe(0);
    h.state.invalidSignature = false;
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    const stage = readJson(h.state.upload).app;
    writeFileSync(path.join(stage, "Contents/Resources/main.jsbundle"), "changed");
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("artifacts changed");
    expect(h.state.submits).toBe(1);
  } finally { h.cleanup(); }
});

test("packaging rejects development artifacts before submitting for notarization", async () => {
  const h = harness();
  try {
    writeFileSync(path.join(h.source, "Contents/Resources/main.jsbundle.map"), "{}");
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("Development artifact");
    expect(h.state.submits).toBe(0);
  } finally { h.cleanup(); }
});

test("command arguments, output chunks, and error messages redact credentials", async () => {
  const root = temporary();
  const secret = "example-private-password";
  try {
    let error = "";
    try {
      await run(root, [process.execPath, "-e", 'process.stdout.write(process.argv.at(-1).slice(0, 8)); setTimeout(() => { process.stderr.write(process.argv.at(-1).slice(8)); process.exit(1); }, 20)', "--", "--password", secret], { capture: true });
    } catch (caught) { error = String(caught); }
    expect(error).toContain("[REDACTED]");
    expect(error).not.toContain(secret);
    const commands = readFileSync(path.join(root, ".spark/commands.jsonl"), "utf8");
    expect(commands).not.toContain(secret);
    const output = readdirSync(path.join(root, ".spark/logs")).map((file) => readFileSync(path.join(root, ".spark/logs", file), "utf8")).join("");
    expect(output).toContain("[REDACTED]");
    expect(output).not.toContain(secret);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("feed-signing retries receive the same verified ZIP without repackaging or resubmitting", async () => {
  const h = harness(); let attempts = 0; let hash = "";
  try {
    h.state.status = "Accepted";
    const deps = { ...h.dependencies, prepareUpdate: async (_root: string, archive: string, buildVersion: string) => {
      expect(buildVersion).toBe("1");
      expect(h.state.calls.some(args => args[0] === "spctl" && args.at(-1)!.includes("verify-archive"))).toBe(true);
      const next = createHash("sha256").update(readFileSync(archive)).digest("hex");
      if (hash) expect(next).toBe(hash); hash = next;
      if (++attempts === 1) throw new Error("Keychain not available");
      return { feed: "appcast.xml", archive, deltas: [] };
    } };
    await expect(packageApp(h.root, {}, deps)).rejects.toThrow("Keychain not available");
    const copies = h.state.calls.filter(args => args[0] === "ditto").length;
    const result = await packageApp(h.root, {}, deps);
    expect(result.pending).toBe(false); expect(attempts).toBe(2);
    expect(h.state.submits).toBe(1); expect(h.state.calls.filter(args => args[0] === "ditto")).toHaveLength(copies);
  } finally { h.cleanup(); }
});
test("configured updates must survive production pruning before packaging", async () => {
  const h = harness();
  try {
    const config = readJson(path.join(h.root, "app.json")); config.expo.extra = { spark: { updates: { feedURL: "https://example.com/appcast.xml", publicKey: Buffer.alloc(32).toString("base64") } } }; writeJson(path.join(h.root, "app.json"), config);
    await expect(packageApp(h.root, {}, h.dependencies)).rejects.toThrow("module was pruned");
    expect(h.state.submits).toBe(0);
  } finally { h.cleanup(); }
});

test("Runner packaging preserves development mode, needs no embedded JS, and skips app updates", async () => {
  const h = harness();
  try {
    h.state.status = "Accepted";
    rmSync(path.join(h.source, "Contents/Resources/main.jsbundle"));
    rmSync(h.map);
    const runtime: Runtime = { schema: 1, framework: VERSION, platform: "macos", arch: "arm64", mode: "go", fingerprint: "runner", modules: {} };
    writeJson(path.join(h.source, "Contents/Resources/spark-runtime.json"), runtime);
    let mode: string | undefined;
    const result = await packageApp(h.root, { runner: true }, { ...h.dependencies,
      build: async (_root, selected) => { mode = selected; return { app: h.source, runtime }; },
      prepareUpdate: async () => { throw new Error("Runner must not generate app update feeds"); },
    });
    expect(mode).toBe("go"); expect(result.pending).toBe(false);
    // A Debug build's symbols list the object files of whoever built it.
    const stripped = h.state.calls.findIndex(args => args[0] === "strip" && args[1] === "-S" && args[2]!.endsWith("MacOS/Probe"));
    expect(stripped).toBeGreaterThanOrEqual(0);
    expect(stripped).toBeLessThan(h.state.calls.findIndex(args => args[0] === "codesign"));
    expect(existsSync(path.join(h.root, "dist/probe-1.0.0-arm64.jsbundle.map"))).toBe(false);
    expect(h.state.submits).toBe(1);
  } finally { h.cleanup(); }
});

test("Intel packaging validates x86_64 and names the distribution by target", async () => {
  const h = harness("x64");
  try {
    h.state.status = "Accepted";
    await packageApp(h.root, { waitMs: 0 }, h.dependencies);
    expect(existsSync(path.join(h.root, "dist/probe-1.0.0-x64.zip"))).toBe(true);
  } finally { h.cleanup(); }
});
test("Intel packaging rejects an ARM executable", async () => {
  const h = harness("x64", "arm64");
  try {
    await expect(packageApp(h.root, { waitMs: 0 }, h.dependencies)).rejects.toThrow("x86_64");
  } finally { h.cleanup(); }
});
