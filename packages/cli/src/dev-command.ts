import { ensurePatchRegistry } from "@legendapp/spark-desktop-config/patch-registry.cjs";
import { spawnProcess } from "./process.ts";
import path from "node:path";
import { prepareConfig, selectTarget, supportedPlatforms } from "@legendapp/spark-desktop-config/config.cjs";
import { ensureProjectVersion } from "./project-version.ts";
import { dev } from "./dev.ts";
import { findProject } from "./local.ts";
import { hostPlatform } from "./platform.ts";
import { nodeCommand } from "./process.ts";

// Consume only spark options. Expo validates its flags, aliases and values.
export function devArguments(args: string[]) {
  const spark: { project?: string; platform?: string; prebuiltBinary?: string; noOpen?: boolean; appArgs?: string[] } = {};
  const expo: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const [key, ...inline] = arg.split("=");
    if (key === "--no-open") {
      if (inline.length) throw new Error("--no-open does not take a value");
      spark.noOpen = true;
    } else if (key === "--app-arg") {
      const value = inline.length ? inline.join("=") : args[++i];
      if (value === undefined) throw new Error("--app-arg needs a value");
      (spark.appArgs ??= []).push(value);
    } else if (["--prebuilt-binary", "--go-binary"].includes(key!)) {
      throw new Error(`Unknown Spark option: ${key}; use --runner-binary`);
    } else if (["--project", "--platform", "--runner-binary"].includes(key!)) {
      const value = inline.length ? inline.join("=") : args[++i];
      if (!value || value.startsWith("-")) throw new Error(`${key} needs a value`);
      if (key === "--project") spark.project = value;
      else if (key === "--platform") spark.platform = value;
      else spark.prebuiltBinary = value;
    } else expo.push(arg);
  }
  return { ...spark, expo };
}

export function devTargets(platforms: string[], initial?: string, host = hostPlatform()) {
  if (initial && !platforms.includes(initial)) throw new Error(`Platform ${initial} is not supported by this project`);
  const selected = selectTarget(platforms, initial ?? (platforms.includes(host) ? host : undefined));
  return { desktop: ["macos", "windows"].includes(selected) ? selected : undefined, initial: selected };
}

export async function devCommand(args: string[]) {
  const options = devArguments(args);
  const start = path.resolve(options.project ?? process.cwd());
  if (options.expo.includes("--help") || options.expo.includes("-h")) {
    console.log("spark dev options:\n  --project <directory>    Application directory\n  --platform <platform>    Mobile and web targets use Expo without desktop preparation\n  --runner-binary <path>  Register and use a Spark Runner\n  --app-arg <value>        Pass a desktop launch argument (repeatable)\n  --no-open                Wait for a launch key (explicit Expo launch flags still apply)\n\nAll other options belong to expo start:\n");
    const child = spawnProcess(nodeCommand(start, "expo", "expo", ["start", "--help"]), { cwd: start, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
    process.exitCode = await child.exited;
    return;
  }
  const root = findProject(start);
  ensureProjectVersion(root, { startup: true });
  const expoTarget = options.expo.find(arg => ["--ios", "--android", "--web"].includes(arg))?.slice(2);
  const { desktop, initial } = devTargets(supportedPlatforms(root), options.platform ?? expoTarget ?? process.env.SPARK_PLATFORM);
  process.env.SPARK_PLATFORM = initial;
  const expo = [...options.expo];
  if (!options.noOpen && !expoTarget && ["ios", "android", "web"].includes(initial)) expo.push(`--${initial}`);
  if (desktop) {
    await ensurePatchRegistry(root);
    await dev(root, options.prebuiltBinary, expo, !!options.noOpen || (desktop === "windows" ? process.platform !== "win32" : process.platform !== "darwin"), options.appArgs);
  } else {
    if (options.prebuiltBinary) throw new Error("--runner-binary needs a desktop platform in desktop.config.json");
    prepareConfig(root);
    const child = spawnProcess(nodeCommand(root, "expo", "expo", ["start", root, ...expo]), {
      cwd: root, env: { ...process.env, SPARK_DEV_SESSION: "1" }, stdin: "inherit", stdout: "inherit", stderr: "inherit",
    });
    const stop = () => child.kill();
    process.on("SIGINT", stop); process.on("SIGTERM", stop);
    try { process.exitCode = await child.exited; }
    finally { process.off("SIGINT", stop); process.off("SIGTERM", stop); }
  }
}
