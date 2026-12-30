import { releaseCommand } from "../packages/cli/src/errors.ts";
import { loadReleaseEnv } from "./release-env.ts";
import { spawnProcess } from "../packages/cli/src/process.ts";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { run } from "../packages/cli/src/commands.ts";
import { readJson, VERSION } from "../packages/cli/src/project.ts";
import { alreadyPublished, checkReleaseTags, latestChannel, publishedPackages, publishAndWait, releaseNotes, releaseTagMatches, waitForReleaseTags, verifyCreatorArchive, requireNpmTerminal } from "./npm-release.ts";
import { validateRegistry } from "../packages/config-plugin/patch-registry.cjs";

const root = path.resolve(import.meta.dirname, "..");
await releaseCommand(root, async () => {
  const args = process.argv.slice(2);
  if (args.some(arg => !["--latest", "--next"].includes(arg))) throw new Error("Usage: bun run release:publish [--latest | --next]");
  const latest = latestChannel(VERSION, { latest: args.includes("--latest"), next: args.includes("--next") });
  const releaseFlags = VERSION.includes("-") ? ["--prerelease", "--latest=false"] : ["--prerelease=false", "--latest"];
  loadReleaseEnv(root);
  const folder = path.join(root, "artifacts/releases", VERSION);
  const release = readJson(path.join(folder, "release.json"));
  const revision = (await run(root, ["git", "rev-parse", "HEAD"], { capture: true })).trim();
  if (release.version !== VERSION || release.revision !== revision || (await run(root, ["git", "status", "--porcelain"], { capture: true })).trim()) throw new Error("Publishing requires the clean source revision used to assemble this release.");
  for (const [name, hash] of Object.entries(release.sha256)) {
    if (path.basename(name) !== name || createHash("sha256").update(readFileSync(path.join(folder, name))).digest("hex") !== hash) throw new Error(`Release artifact changed: ${name}`);
  }
  if (!release.sha256[release.npm] || !release.sha256[release.createNpm] || !release.sha256["runner-manifest.json"]) throw new Error("Incomplete release artifact manifest");
  verifyCreatorArchive(root, VERSION, path.join(folder, release.createNpm));
  requireNpmTerminal();
  console.log("\n========== npm browser authentication ==========\nFollow the npm authentication URL printed in this terminal. Keep stdout attached to the terminal.\n===============================================\n");
  const repo = "LegendApp/legend-spark", tag = `v${VERSION}`;
  const repository = JSON.parse(await run(root, ["gh", "repo", "view", repo, "--json", "visibility"], { capture: true }));
  if (repository.visibility !== "PUBLIC") throw new Error("Runner downloads require a public distribution repository. Do not publish npm while release assets are private.");
  await run(root, ["gh", "auth", "status"], { capture: true });
  await run(root, ["npm", "whoami"], { capture: true });
  const archives = [release.npm, release.createNpm].map(file => path.join(folder, file));
  const registryCommand = async (argv: string[]) => {
    const child = spawnProcess(argv, { cwd: root, stdout: "pipe", stderr: "pipe" });
    const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout!).text(), new Response(child.stderr!).text()]);
    return { code, output: code ? out + err : out };
  };
  const channel = latest ? "latest" : "next";
  await checkReleaseTags(VERSION, channel, registryCommand);
  const published = [];
  for (const [index, name] of publishedPackages.entries()) published.push(await alreadyPublished(VERSION, archives[index]!, registryCommand, name));
  if ((await run(root, ["git", "rev-parse", "--verify", `refs/tags/${tag}^{commit}`], { capture: true })).trim() !== revision)
    throw new Error("Local release tag does not point at the staged source revision");
  await run(root, ["git", "fetch", "origin", "+refs/heads/main:refs/remotes/origin/main"]);
  let pushMain = true;
  try { await run(root, ["git", "merge-base", "--is-ancestor", "refs/remotes/origin/main", "HEAD"], { capture: true }); }
  catch {
    // A retry after main advanced can still publish the same immutable release.
    try { await run(root, ["git", "merge-base", "--is-ancestor", "HEAD", "refs/remotes/origin/main"], { capture: true }); }
    catch { throw new Error("Release and origin/main have diverged. Preserve the artifacts and resolve main before publishing."); }
    pushMain = false;
  }
  let existing: any;
  try { existing = JSON.parse(await run(root, ["gh", "release", "view", tag, "--repo", repo, "--json", "isDraft,assets"], { capture: true })); }
  catch {
    const notes = path.join(folder, "release-notes.md");
    writeFileSync(notes, releaseNotes(readFileSync(path.join(root, "CHANGELOG.md"), "utf8"), VERSION) + "\n\nRequires Node 24.19.0 or newer. Runner downloads automatically on first desktop launch.\n");
    await run(root, ["gh", "release", "create", tag, "--repo", repo, "--target", "main", "--draft", ...releaseFlags, "--title", `Spark ${VERSION}`, "--notes-file", notes]);
    await run(root, ["gh", "release", "upload", tag, "--repo", repo, ...Object.keys(release.sha256).map(name => path.join(folder, name)), path.join(folder, "checksums.txt"), path.join(folder, "release.json")]);
    existing = { isDraft: true };
  }
  // Read authenticated GitHub assets while draft; verify bytes before making URLs public.
  // The tag endpoint omits drafts, so only a draft falls back to listing releases.
  let uploaded: any;
  try { uploaded = JSON.parse(await run(root, ["gh", "api", `repos/${repo}/releases/tags/${tag}`], { capture: true })); }
  catch { uploaded = JSON.parse(await run(root, ["gh", "api", `repos/${repo}/releases`, "--paginate", "--slurp"], { capture: true })).flat().find((item: any) => item.tag_name === tag); }
  if (!uploaded) throw new Error("Uploaded release could not be found");
  let assets = uploaded.assets;
  if (uploaded.draft) {
    const missing = [...Object.keys(release.sha256), "checksums.txt", "release.json"].filter(name => !assets.some((asset: any) => asset.name === name));
    if (missing.length) {
      await run(root, ["gh", "release", "upload", tag, "--repo", repo, ...missing.map(name => path.join(folder, name))]);
      assets = JSON.parse(await run(root, ["gh", "api", `repos/${repo}/releases/${uploaded.id}`], { capture: true })).assets;
    }
  }
  for (const [name, expected] of Object.entries(release.sha256)) {
    const asset = assets.find((item: any) => item.name === name);
    if (!asset || asset.digest !== `sha256:${expected}`) throw new Error(`GitHub asset is missing or has a different digest: ${name}. Preserve the release and repair the upload explicitly.`);
  }
  // SDK adapters download from this exact revision on first install.
  await run(root, ["git", "push", "--atomic", "origin", ...(pushMain ? ["HEAD:refs/heads/main"] : []), `refs/tags/${tag}`]);
  const ref = JSON.parse(await run(root, ["gh", "api", `repos/${repo}/git/ref/tags/${tag}`], { capture: true }));
  let commit = ref.object;
  if (commit.type === "tag") commit = JSON.parse(await run(root, ["gh", "api", `repos/${repo}/git/tags/${commit.sha}`], { capture: true })).object;
  if (commit.type !== "commit" || commit.sha !== revision) throw new Error("Release tag does not point at the staged source revision");
  const registry = await fetch(`https://raw.githubusercontent.com/${repo}/${revision}/patches/registry.json`, {
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!registry.ok || !Buffer.from(await registry.arrayBuffer()).equals(readFileSync(path.join(root, "patches/registry.json"))))
    throw new Error("Public patch registry is unavailable or differs from the release. Retry the same release after GitHub serves the staged revision.");
  const patches = new Map<string, string>();
  const index = validateRegistry(JSON.parse(readFileSync(path.join(root, "patches/registry.json"), "utf8")));
  for (const library of Object.values(index.libraries)) for (const entry of library.versions) {
    if (entry.patch) patches.set(entry.patch, entry.sha256!);
    if (entry.sdkPatch) patches.set(entry.sdkPatch, entry.sdkSha256!);
  }
  // The SDK also advertises library fixes separately from the compatibility registry.
  for (const file of readdirSync(path.join(root, "patches/fixes"))) {
    if (file.endsWith(".patch")) patches.set(`fixes/${file}`, createHash("sha256").update(readFileSync(path.join(root, "patches/fixes", file))).digest("hex"));
  }
  const files = [...patches];
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map(async ([file, hash]) => {
      const response = await fetch(`https://raw.githubusercontent.com/${repo}/${revision}/patches/${file}`, {
        redirect: "error", signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || createHash("sha256").update(new Uint8Array(await response.arrayBuffer())).digest("hex") !== hash)
        throw new Error(`Public patch ${file} is unavailable or has a different hash. Retry this release after GitHub serves the staged revision.`);
    }));
  }
  const runners = Object.keys(release.sha256).filter(name => /^spark-runner-[\w-]+\.zip$/.test(name));
  if (!runners.length) throw new Error("Missing staged Spark Runner");
  if (existing.isDraft) await run(root, ["gh", "release", "edit", tag, "--repo", repo, "--draft=false", ...releaseFlags]);
  // A draft's authenticated asset digest does not establish public availability.
  for (const name of runners) {
    const response = await fetch(`https://github.com/${repo}/releases/download/${tag}/${name}`, { signal: AbortSignal.timeout(180000) });
    if (!response.ok || !response.body) throw new Error(`Public Runner unavailable: ${name} (HTTP ${response.status}). Retry the same release.`);
    const digest = createHash("sha256");
    for await (const chunk of response.body) digest.update(chunk);
    if (digest.digest("hex") !== release.sha256[name]) throw new Error(`Public Runner hash mismatch: ${name}`);
  }
  // npm web authentication needs the terminal; piping output disables its prompt.
  // Publish straight to the release channel: the SDK moves before the creator that pins it.
  for (const [index, name] of publishedPackages.entries()) {
    const archive = archives[index]!;
    await publishAndWait(root, { name, version: VERSION, revision, archive, published: published[index]! }, registryCommand, async () => {
      await releaseTagMatches(name, VERSION, channel, registryCommand);
      const publish = spawnProcess(["npm", "publish", archive, "--access", "public", "--tag", channel], { cwd: root, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
      const publishCode = await publish.exited;
      if (publishCode) throw new Error(`npm publish ${name} exited ${publishCode}`);
    });
    // Repairs the channel when a resumed publication found the version already published.
    if (!await releaseTagMatches(name, VERSION, channel, registryCommand)) {
      const promote = spawnProcess(["npm", "dist-tag", "add", `${name}@${VERSION}`, channel], { cwd: root, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
      if (await promote.exited) throw new Error(`npm ${name} ${channel} tag failed; retry with the same release artifacts`);
    }
    await waitForReleaseTags(VERSION, latest, registryCommand, undefined, name);
  }
  console.log(`Published ${tag} under ${channel}. Native UI and clean-machine Runner acceptance remain separate evidence.`);
});
