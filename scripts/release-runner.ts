import { releaseCommand } from "../packages/cli/src/errors.ts";
import { loadReleaseEnv } from "./release-env.ts";
import { existsSync } from "node:fs";
import path from "node:path";
import { run } from "../packages/cli/src/commands.ts";
import { releaseHome } from "./release-home.ts";
import { VERSION, readJson } from "../packages/cli/src/project.ts";
import { packageApp } from "../packages/cli/src/package.ts";

const root = path.resolve(import.meta.dirname, "..");
await releaseCommand(root, async () => {
  loadReleaseEnv(root);
  if (process.platform !== "darwin") throw new Error("Build the release Runner on macOS.");
  if ((await run(root, ["git", "status", "--porcelain"], { capture: true })).trim()) throw new Error("Commit the release version and source before building Runner.");
  const revision = (await run(root, ["git", "rev-parse", "HEAD"], { capture: true })).trim();
  // Packaging rebuilds the mirrored Runner when its fingerprint differs; that build must record the revision too.
  process.env.SPARK_RELEASE_REVISION = revision;
  process.env.SPARK_HOME = releaseHome(root);
  await run(root, [process.execPath, "scripts/pack.ts"]);
  const project = path.join(process.env.SPARK_HOME, "sdk-builds", VERSION, "SparkRunner");
  // A resumed signing run reuses its original build; a fresh invocation forces a
  // native build carrying the exact source revision instead of trusting old caches.
  if (!process.argv.includes("--resume")) await run(root, [process.execPath, "scripts/spark.mjs", "sdk", "build-runner", "--force"], { env: { SPARK_RELEASE_REVISION: revision, SPARK_RELEASE_FIXED_RUNNER: "1", SPARK_XCODEBUILD_JOBS: "6" } });
  const built = readJson(path.join(project, ".spark/go-build.json"));
  if (built.runtime.sourceRevision !== revision) throw new Error("No Runner build exists for this revision. Run without --resume first.");
  const result = await packageApp(project, { runner: true });
  if (result.pending) process.exitCode = 2;
  else if (process.argv.includes("--no-assemble")) console.log(`Signed Runner: ${result.output}`);
  else await run(root, [process.execPath, "scripts/prepare-release.ts", result.output]);
});
