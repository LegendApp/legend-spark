import { setTimeout as sleep } from "node:timers/promises";
import { prepareUpdate } from "./updates.ts";
import { artifactHash, byteHash, readMap, releaseMapName } from "./artifacts.ts";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, renameSync, openSync, closeSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "./build.ts";
import { credentials, notaryAuth, type Runner, type SigningCredentials } from "./credentials.ts";
import { run } from "./commands.ts";
import { releaseAppExpectation, signApp, signingOrder, validateApp } from "./signing.ts";
import { assertNoHomeFolder } from "./private-paths.ts";
import { digest, readAppConfig, readJson, stateFile, windowsIconFile, writeJson } from "./project.ts";
import { architecture, projectPlatform } from "./platform.ts";
import { installerFacts, installerScript, makeWindowsInstaller } from "./windows-installer.ts";
import { windowsIcon } from "./windows-release.ts";

function stageSourceMap(target: string, legacy: string, build: string, expectedHash: string, previousHash = expectedHash): string {
  for (const [source, hash] of [[target, previousHash], [legacy, previousHash], [build, expectedHash]] as const) {
    const bytes = readMap(source);
    if (!bytes || byteHash(bytes) !== hash) continue;
    if (source === target) {
      chmodSync(target, 0o600);
    } else {
      const temporary = `${target}.${process.pid}.tmp`;
      try {
        writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600 });
        renameSync(temporary, target);
      } finally {
        rmSync(temporary, { force: true });
      }
    }
    return hash;
  }
  throw new Error("Could not find the matching JavaScript source map. Restore it or rebuild and retry packaging.");
}

type PackageState = { phase: "signed" | "submitting" | "submitted" | "accepted" | "complete"; stagedHash: string; archiveHash: string; mapHash?: string; submissionId?: string; output?: string; outputHash?: string };
type PackageResult = { pending: true; submissionId?: string } | { pending: false; output: string; update?: Awaited<ReturnType<typeof prepareUpdate>>; submissionId?: string };
type Dependencies = { run: Runner; build: typeof build; credentials: (root: string) => Promise<SigningCredentials>; wait: (ms: number) => Promise<unknown>; makeInstaller?: typeof makeWindowsInstaller; prepareUpdate?: typeof prepareUpdate };
const defaults: Dependencies = { run, build, credentials, wait: (ms) => sleep(ms) };

export async function packageApp(root: string, options: { force?: boolean; submissionId?: string; waitMs?: number; runner?: boolean } = {}, dependencies: Dependencies = defaults): Promise<PackageResult> {
  const windows = projectPlatform(root) === "windows";
  if (windows && (options.submissionId || options.runner)) throw new Error("Windows installers aren't notarized: --submission-id and Runner packages are for macOS.");
  if (options.submissionId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.submissionId)) throw new Error("Submission ID must be a UUID returned by Apple.");
  mkdirSync(stateFile(root, "packaging"), { recursive: true });
  const lock = stateFile(root, "package.lock");
  try {
    const fd = openSync(lock, "wx");
    writeFileSync(fd, String(process.pid));
    closeSync(fd);
  } catch (error: any) {
    if (error.code !== "EEXIST") throw error;
    const pid = Number(readFileSync(lock, "utf8"));
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); }
      catch (check: any) {
        if (check.code === "ESRCH") {
          rmSync(lock);
          return packageApp(root, options, dependencies);
        }
      }
    }
    throw new Error(`Another packaging run owns this app (${lock}). Wait for it to finish; check the recorded PID before removing a stale lock.`);
  }
  try { return await (windows ? packageWindows : packageUnlocked)(root, options, dependencies); }
  finally { rmSync(lock, { force: true }); }
}

/** One file that installs the release build for the user who runs it, without asking for an administrator. */
async function packageWindows(root: string, options: { force?: boolean }, deps: Dependencies): Promise<PackageResult> {
  const { expo } = readAppConfig(root), arch = architecture("windows");
  // Before the build, which takes minutes.
  const facts = installerFacts(expo, arch), file = windowsIconFile(root, expo);
  const { app, releaseArtifacts } = await deps.build(root, "release", options.force);
  if (!releaseArtifacts) throw new Error("The build has no verified JavaScript source map. Rebuild and retry packaging.");
  const icon = file ? await windowsIcon(root, file) : undefined;
  const script = installerScript(facts, { arch, icon: icon !== undefined });
  const key = digest(JSON.stringify({ recipe: 1, app: releaseArtifacts.appHash, script, icon: icon && byteHash(icon) }));
  const folder = stateFile(root, `packaging/${key}`), statePath = path.join(folder, "state.json"), stagedMap = path.join(folder, releaseMapName);
  mkdirSync(folder, { recursive: true });
  const safeName = `${expo.slug ?? expo.name}-${expo.version}-${arch}`.replace(/[^A-Za-z0-9._-]/g, "-");
  const output = path.join(root, "dist", `${safeName}-setup.exe`);
  const state: PackageState | undefined = existsSync(statePath) ? readJson(statePath) : undefined;
  if (!options.force && state?.output === output && existsSync(output) && byteHash(readFileSync(output)) === state.outputHash) console.log("The installer is up to date.");
  else {
    if (!process.env.CI) assertNoHomeFolder(app);
    const work = path.join(folder, "installer");
    const installer = await (deps.makeInstaller ?? makeWindowsInstaller)(root, app, work, `${safeName}-setup`, { script, facts, icon });
    if (artifactHash(app) !== releaseArtifacts.appHash) throw new Error("The release app changed while it was packed. Retry packaging after the other build finishes.");
    if (!process.env.CI) assertNoHomeFolder(installer);
    const buildMap = path.join(path.dirname(app), releaseMapName);
    const mapHash = stageSourceMap(stagedMap, stagedMap, buildMap, releaseArtifacts.mapHash);
    mkdirSync(path.dirname(output), { recursive: true });
    renameSync(installer, output);
    rmSync(work, { recursive: true, force: true });
    writeJson(statePath, { phase: "complete", stagedHash: releaseArtifacts.appHash, archiveHash: byteHash(readFileSync(output)), mapHash, output, outputHash: byteHash(readFileSync(output)) } satisfies PackageState);
  }
  console.log(`Private source map: ${stagedMap}`);
  console.log(`This installer is not signed: Windows warns people who download it that its publisher is unknown. Spark does not sign Windows apps yet.\n\nReady: ${output}`);
  return { pending: false, output };
}

async function packageUnlocked(root: string, options: { force?: boolean; submissionId?: string; waitMs?: number; runner?: boolean }, deps: Dependencies): Promise<PackageResult> {
  const execute = deps.run;
  const identity = await deps.credentials(root);
  console.log(`Signing identity: ${identity.name}`);
  const result = await deps.build(root, options.runner ? "go" : "release", options.force);
  const releaseArtifacts = options.runner ? undefined : result.releaseArtifacts;
  if (!options.runner && !releaseArtifacts) throw new Error("The build has no verified JavaScript source map. Rebuild and retry packaging.");
  const config = readAppConfig(root).expo;
  if (config.extra?.spark?.updates && !result.runtime.modules["@legendapp/spark-updates"]) throw new Error("Updates are configured but the module was pruned. Import @legendapp/spark/updates from the app entry.");
  const info = JSON.parse(await execute(root, ["plutil", "-convert", "json", "-o", "-", path.join(result.app, "Contents/Info.plist")], { capture: true }));
  const expected = releaseAppExpectation(root, result.runtime, config, info.CFBundleVersion);
  const { entitlements, byPath } = expected;
  const inputHash = releaseArtifacts?.appHash ?? artifactHash(result.app);
  const key = digest(JSON.stringify({ recipe: 1, inputHash, identity: identity.hash, entitlements, byPath }));
  const folder = stateFile(root, `packaging/${key}`);
  const app = path.join(folder, path.basename(result.app));
  const safeName = `${config.slug ?? config.name}-${config.version}-${result.runtime.arch}`.replace(/[^A-Za-z0-9._-]/g, "-");
  const upload = path.join(folder, `${safeName}-${key.slice(0, 16)}-notary.zip`);
  const statePath = path.join(folder, "state.json");
  const output = path.join(root, "dist", `${safeName}.zip`);
  const legacyMap = path.join(root, "dist", `${safeName}.jsbundle.map`);
  const stagedMap = path.join(folder, releaseMapName);
  const buildMap = path.join(path.dirname(result.app), releaseMapName);
  mkdirSync(folder, { recursive: true });
  let state: PackageState;
  function verifyMap() {
    if (!releaseArtifacts) return;
    const mapHash = stageSourceMap(stagedMap, legacyMap, buildMap, releaseArtifacts.mapHash, state.mapHash);
    if (state.mapHash !== mapHash) {
      state.mapHash = mapHash;
      writeJson(statePath, state);
    }
  }
  if (existsSync(statePath)) {
    state = readJson(statePath);
    if (!existsSync(app) || artifactHash(app) !== state.stagedHash || !existsSync(upload) || byteHash(readFileSync(upload)) !== state.archiveHash) {
      throw new Error(`The staged notarization artifacts changed. Preserve ${statePath} for submission recovery; rebuild from clean inputs before retrying.`);
    }
    await validateApp(root, app, identity, expected, false, execute);
  } else {
    rmSync(app, { recursive: true, force: true });
    cpSync(result.app, app, { recursive: true, verbatimSymlinks: true });
    if (artifactHash(app) !== inputHash) throw new Error("The release app changed while copying it. Retry packaging after the other build finishes.");
    const mapHash = releaseArtifacts && stageSourceMap(stagedMap, legacyMap, buildMap, releaseArtifacts.mapHash);
    // The Runner is a Debug build, whose debug information lists every object file of the machine that built it.
    if (options.runner) for (const file of signingOrder(app)) if (statSync(file).isFile()) await execute(root, ["strip", "-S", file], { capture: true });
    // A build service's account is nobody's, and prebuilt libraries often come from the same one.
    if (!process.env.CI) assertNoHomeFolder(app);
    await signApp(root, app, identity, entitlements, byPath, execute);
    await validateApp(root, app, identity, expected, false, execute);
    console.log("✓ Release app signed and verified");
    await execute(root, ["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, upload], { capture: true });
    state = { phase: "signed", stagedHash: artifactHash(app), archiveHash: byteHash(readFileSync(upload)), mapHash };
    writeJson(statePath, state);
  }
  verifyMap();
  // Reuse the exact verified distribution bytes on retries, including when feed
  // signing failed after notarization. Re-stapling could change the archive.
  if (state.phase === "complete" && state.output && state.outputHash && existsSync(state.output)) {
    if (byteHash(readFileSync(state.output)) !== state.outputHash) throw new Error("The completed distribution archive changed. Restore it or package a new build number.");
    if (releaseArtifacts) rmSync(legacyMap, { force: true });
    const update = await (options.runner ? Promise.resolve(undefined) : (deps.prepareUpdate ?? prepareUpdate)(root, state.output, String(expected.buildVersion)));
    if (releaseArtifacts) console.log(`Private source map: ${stagedMap}`);
    console.log(`Ready: ${state.output}`);
    return { pending: false as const, output: state.output, update, submissionId: state.submissionId };
  }
  const notary = async (command: string, ...args: string[]) => JSON.parse(await execute(root, ["xcrun", "notarytool", command, ...args, ...notaryAuth(identity), "--output-format", "json"], { capture: true }));
  if (options.submissionId) {
    if (state.submissionId && state.submissionId !== options.submissionId) throw new Error("This artifact already has a different notarization submission ID.");
    const recovered = await notary("info", options.submissionId);
    if (recovered.id !== options.submissionId || recovered.name !== path.basename(upload)) throw new Error("That notarization submission does not match this upload filename.");
    state.submissionId = options.submissionId;
    state.phase = "submitted";
    writeJson(statePath, state);
  }
  if (!state.submissionId) {
    if (state.phase !== "signed") throw new Error("The previous notarization submission has an unknown outcome. Find its ID using notarytool history, then run spark package --submission-id <id>. spark will not submit it twice automatically.");
    state.phase = "submitting";
    writeJson(statePath, state);
    console.log("Submitting the signed app to Apple for notarization…");
    const submitted = await notary("submit", upload, "--no-wait");
    if (typeof submitted.id !== "string" || !/^[0-9a-f-]{36}$/i.test(submitted.id)) throw new Error("Apple did not return a valid submission ID. Run spark package again for recovery instructions.");
    state.submissionId = submitted.id;
    state.phase = "submitted";
    writeJson(statePath, state);
  }
  const submissionId = state.submissionId;
  if (!submissionId || !/^[0-9a-f-]{36}$/i.test(submissionId)) throw new Error("Invalid saved notarization submission ID.");
  const deadline = Date.now() + (options.waitMs ?? 120_000);
  while (true) {
    const response = await notary("info", submissionId);
    if (response.status === "Accepted") break;
    if (response.status !== "In Progress") {
      const log = await notary("log", submissionId);
      writeJson(path.join(folder, "notary-log.json"), log);
      throw new Error(`Notarization ${response.status}. See ${path.join(folder, "notary-log.json")}. Fix the reported issues and package a new build.`);
    }
    console.log(`Apple is processing submission ${state.submissionId}…`);
    if (Date.now() >= deadline) {
      console.log("Notarization is still pending. Run spark package again to resume; the app will not be rebuilt or resubmitted if its inputs are unchanged.");
      return { pending: true as const, submissionId: state.submissionId };
    }
    await deps.wait(Math.min(15_000, Math.max(0, deadline - Date.now())));
  }
  const log = await notary("log", submissionId);
  writeJson(path.join(folder, "notary-log.json"), log);
  if (log.sha256?.toLowerCase() !== state.archiveHash) throw new Error("Apple’s notarization log does not match the uploaded archive hash.");
  state.phase = "accepted";
  writeJson(statePath, state);
  console.log("✓ Notarization accepted");
  // Keep the submitted artifact immutable. An interrupted staple/validation run
  // can recreate this final copy without losing its accepted submission.
  const finalApp = path.join(folder, "final", path.basename(app));
  rmSync(path.dirname(finalApp), { recursive: true, force: true });
  mkdirSync(path.dirname(finalApp), { recursive: true });
  cpSync(app, finalApp, { recursive: true, verbatimSymlinks: true });
  await execute(root, ["xcrun", "stapler", "staple", finalApp], { capture: true });
  await validateApp(root, finalApp, identity, expected, true, execute);
  const archive = path.join(folder, `${safeName}.zip`);
  await execute(root, ["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", finalApp, archive], { capture: true });
  const extracted = path.join(folder, "verify-archive");
  rmSync(extracted, { recursive: true, force: true });
  mkdirSync(extracted, { recursive: true });
  try {
    await execute(root, ["ditto", "-x", "-k", archive, extracted], { capture: true });
    const entries = readdirSync(extracted).filter((name) => name !== "__MACOSX");
    if (entries.length !== 1 || !entries[0]!.endsWith(".app")) throw new Error("Distribution archive must contain exactly one app.");
    await validateApp(root, path.join(extracted, entries[0]!), identity, expected, true, execute);
  } finally { rmSync(extracted, { recursive: true, force: true }); }
  mkdirSync(path.dirname(output), { recursive: true });
  const temporary = `${output}.${process.pid}.tmp`;
  try {
    cpSync(archive, temporary);
    verifyMap();
    renameSync(temporary, output);
    rmSync(legacyMap, { force: true });
  } finally {
    rmSync(temporary, { force: true });
  }
  state.phase = "complete";
  state.output = output;
  state.outputHash = byteHash(readFileSync(output));
  writeJson(statePath, state);
  const update = await (options.runner ? Promise.resolve(undefined) : (deps.prepareUpdate ?? prepareUpdate)(root, output, String(expected.buildVersion)));
  if (releaseArtifacts) console.log(`Private source map: ${stagedMap}`);
  console.log(`✓ Notarization ticket attached\n✓ Distribution archive verified\n\nReady: ${output}`);
  return { pending: false as const, output, update, submissionId: state.submissionId };
}
