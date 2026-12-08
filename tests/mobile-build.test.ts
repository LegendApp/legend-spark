import { expect, test } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnProcess } from "../packages/cli/src/process.ts";

const cli = path.resolve(import.meta.dirname, "../packages/cli/src/index.ts");
const { version } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../packages/cli/package.json"), "utf8"));

test("iOS builds run Expo for iOS, as Release unless --dev", async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-mobile-build-"));
  const write = (file: string, content: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  try {
    write("package.json", JSON.stringify({ name: "app", dependencies: {} }));
    write(".spark/version", `${version}\n`);
    write("desktop.config.json", JSON.stringify({ name: "App", projectId: "app", version: "1.0.0", platforms: ["ios", "android", "macos"], macos: { bundleIdentifier: "com.example.app" } }));
    write("node_modules/@legendapp/spark/package.json", JSON.stringify({ name: "@legendapp/spark", version }));
    write("node_modules/expo/package.json", JSON.stringify({ name: "expo", bin: { expo: "cli.js" } }));
    write("node_modules/expo/cli.js", "require('node:fs').writeFileSync('expo.json', JSON.stringify([process.env.SPARK_PLATFORM, ...process.argv.slice(2)]))");
    const build = async (...args: string[]) => {
      const env: NodeJS.ProcessEnv = { ...process.env, CI: "1" };
      delete env.SPARK_PLATFORM;
      const child = spawnProcess([process.execPath, cli, "build", "--project", root, ...args], { env, stdout: "pipe", stderr: "pipe" });
      const [error, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
      return code ? error : JSON.parse(readFileSync(path.join(root, "expo.json"), "utf8"));
    };
    expect(await build("--platform", "ios", "--device", "Phone")).toEqual(["ios", "run:ios", "--configuration", "Release", "--no-bundler", "--device", "Phone"]);
    expect(await build("--platform", "ios", "--dev")).toEqual(["ios", "run:ios"]);
    expect(await build("--platform", "ios", "--port", "8082")).toContain("--port is for --dev builds");
    expect(await build("--platform", "android")).toContain("Android builds use --dev");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
