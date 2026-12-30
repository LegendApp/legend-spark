import { afterEach, expect, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnProcess } from "../packages/cli/src/process.ts";
import { claudePointer, mergePointer, migrateProject, migrations, planMigrations, pointer, refreshPointers } from "../packages/cli/src/migrations.cjs";
import { ensureProjectVersion } from "../packages/cli/src/project-version.ts";

const version = JSON.parse(readFileSync("packages/cli/package.json", "utf8")).version;
const roots: string[] = [];
function app(installed = version) {
  const root = mkdtempSync(path.join(os.tmpdir(), "spark-migration-"));
  roots.push(root);
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: { "@legendapp/spark": installed } }));
  mkdirSync(path.join(root, "node_modules/@legendapp/spark"), { recursive: true });
  writeFileSync(path.join(root, "node_modules/@legendapp/spark/package.json"), JSON.stringify({ name: "@legendapp/spark", version: installed, exports: { "./package.json": "./package.json" } }));
  writeFileSync(path.join(root, "desktop.config.json"), JSON.stringify({ projectId: "migration-test", platforms: ["macos", "windows"] }));
  return root;
}
function stamp(root: string, value: string) {
  mkdirSync(path.join(root, ".spark"), { recursive: true });
  writeFileSync(path.join(root, ".spark/version"), value + "\n");
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

test("pointer merging preserves all user content and replaces only the marked section", () => {
  const source = "# Team instructions\nUse pnpm.\n";
  const merged = mergePointer(source);
  expect(merged.startsWith(source)).toBe(true);
  expect(merged).toContain(pointer);
  expect(mergePointer(merged)).toBe(merged);
  const customized = `Prefix\n<!-- spark:skill:start -->\nold pointer\n<!-- spark:skill:end -->\nSuffix`;
  expect(mergePointer(customized)).toBe(`Prefix\n${pointer}\nSuffix`);
});

test("malformed markers leave every pointer file untouched", () => {
  const root = app();
  writeFileSync(path.join(root, "AGENTS.md"), "User instructions");
  writeFileSync(path.join(root, "CLAUDE.md"), "<!-- spark:skill:start -->");
  expect(() => refreshPointers(root)).toThrow("run spark upgrade");
  expect(readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("User instructions");
  expect(existsSync(path.join(root, ".claude"))).toBe(false);
  for (const text of ["<!-- spark:skill:end -->", "<!-- spark:skill:end --><!-- spark:skill:start -->", pointer + pointer]) expect(() => mergePointer(text)).toThrow();
});

test("pointer refresh preserves a user Claude skill and does not rewrite unchanged files", () => {
  const root = app();
  const file = path.join(root, ".claude/skills/spark/SKILL.md");
  mkdirSync(path.dirname(file), { recursive: true });
  const user = "---\nname: my-spark\ndescription: Custom guidance.\n---\n\nKeep this.\n";
  writeFileSync(file, user);
  refreshPointers(root);
  const content = readFileSync(file, "utf8");
  const time = statSync(file).mtimeMs;
  expect(content.startsWith(user)).toBe(true);
  expect(content).toContain(pointer);
  refreshPointers(root);
  expect(readFileSync(file, "utf8")).toBe(content);
  expect(statSync(file).mtimeMs).toBe(time);
});

test("unrecorded and older apps migrate once with one shared version across platforms", () => {
  const root = app();
  migrateProject(root, version, true, { fromVersion: version });
  ensureProjectVersion(root);
  expect(readFileSync(path.join(root, ".spark/version"), "utf8")).toBe(version + "\n");
  expect(readFileSync(path.join(root, ".claude/skills/spark/SKILL.md"), "utf8")).toBe(claudePointer);
  const time = statSync(path.join(root, ".spark/version")).mtimeMs;
  expect(migrateProject(root, version)).toEqual([]);
  expect(statSync(path.join(root, ".spark/version")).mtimeMs).toBe(time);
  expect(existsSync(path.join(root, ".spark/platforms"))).toBe(false);
  // Below 0.0.2, whose breaking migration needs spark upgrade.
  const older = app("0.0.1");
  stamp(older, "0.0.1-next.3");
  expect(migrateProject(older, "0.0.1")).toEqual(["0.0.1-next.4"]);
});

test("automatic migration stops before any writes when a pending step is unsafe", () => {
  const root = app();
  stamp(root, "0.0.1-next.3");
  const step = { version: "0.0.1-next.4", automatic: false, apply: (context: import("../packages/cli/src/migration-helpers.cjs").MigrationContext) => { context.writeFile("migrated", "yes"); } };
  migrations.push(step);
  try {
    expect(() => ensureProjectVersion(root)).toThrow("Run spark upgrade");
    expect(existsSync(path.join(root, "AGENTS.md"))).toBe(false);
    expect(existsSync(path.join(root, "migrated"))).toBe(false);
    expect(readFileSync(path.join(root, ".spark/version"), "utf8")).toBe("0.0.1-next.3\n");
    migrateProject(root, version, false);
    expect(readFileSync(path.join(root, "migrated"), "utf8")).toBe("yes");
  } finally { migrations.pop(); }
});

test("failed idempotent migrations retain the old stamp and can retry", () => {
  const target = "0.0.1";
  const root = app(target);
  stamp(root, "0.0.1-next.3");
  let fail = true;
  migrations.push({ version: "0.0.1-next.4", automatic: true, apply: () => { if (fail) throw new Error("migration failed"); } });
  try {
    expect(() => migrateProject(root, target)).toThrow("migration failed");
    expect(readFileSync(path.join(root, ".spark/version"), "utf8")).toBe("0.0.1-next.3\n");
    fail = false;
    migrateProject(root, target);
    expect(readFileSync(path.join(root, ".spark/version"), "utf8")).toBe(target + "\n");
  } finally { migrations.pop(); }
});

test("invalid records, downgrades and a different installed CLI stop with upgrade guidance", () => {
  const root = app();
  for (const record of ["", "broken", "999.0.0"]) {
    stamp(root, record);
    expect(() => ensureProjectVersion(root)).toThrow("Run spark upgrade");
    expect(existsSync(path.join(root, "AGENTS.md"))).toBe(false);
  }
  expect(() => ensureProjectVersion(app("999.0.0"))).toThrow("app's installed CLI");
});

test.each(["dev", "build", "prebuild", "doctor"])("spark %s refuses downgraded project state before starting tools", async command => {
  const root = app();
  stamp(root, "999.0.0");
  const child = spawnProcess([process.execPath, path.resolve("packages/cli/src/index.ts"), command, "--project", root], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code).toBe(1);
  expect(out + err).toContain("Run spark upgrade");
  expect(existsSync(path.join(root, ".spark/commands.jsonl"))).toBe(false);
});

test("camera removal requires manual upgrade steps and records them once", () => {
  const target = "0.0.2";
  const root = app(target);
  stamp(root, "0.0.1");
  writeFileSync(path.join(root, "App.tsx"), "import { Camera } from '@legendapp/spark/camera';\n");
  expect(() => migrateProject(root, target)).toThrow("Run spark upgrade");
  expect(existsSync(path.join(root, ".spark/upgrade-notes.md"))).toBe(false);
  expect(readFileSync(path.join(root, ".spark/version"), "utf8")).toBe("0.0.1\n");
  expect(migrateProject(root, target, false)).toEqual([target]);
  const notes = readFileSync(path.join(root, ".spark/upgrade-notes.md"), "utf8");
  expect(notes).toContain("@legendapp/spark/camera was removed");
  expect(notes).toContain("Apps importing @legendapp/spark/markdown, /html, /webview or /sqlite must add");
  expect(notes).toContain("see the linked upgrade notes for exact version pins");
  expect(notes).toContain("Rebuild custom runtimes");
  expect(notes).toContain("Spark now targets Expo SDK 55");
  expect(notes).toContain("UPGRADING.md#002");
  expect(readFileSync(path.join(root, "App.tsx"), "utf8")).toContain("@legendapp/spark/camera");
  expect(migrateProject(root, target, false)).toEqual([]);
  expect(readFileSync(path.join(root, ".spark/upgrade-notes.md"), "utf8")).toBe(notes);
});

test("0.0.4 records the breaking native-data review without changing app dependencies", () => {
  const root = app("0.0.4");
  stamp(root, "0.0.3");
  const file = path.join(root, "package.json"), before = readFileSync(file, "utf8");
  const planned = planMigrations(root, "0.0.4");
  expect(planned.versions).toEqual(["0.0.4"]);
  expect(migrations.find(step => step.version === "0.0.4")).toMatchObject({ breaking: true, automatic: false });
  expect(planned.manualSteps[0].message).toContain("ambiguous sources");
  expect(planned.manualSteps[0].notes).toContain("UPGRADING.md#004");
  migrateProject(root, "0.0.4", false);
  expect(readFileSync(file, "utf8")).toBe(before);
  expect(planMigrations(root, "0.0.4").versions).toEqual([]);
});

test("0.0.11 warns about both macOS MMKV stores once and leaves migration to the app", () => {
  const root = app("0.0.11");
  stamp(root, "0.0.10");
  refreshPointers(root);
  const plan = planMigrations(root, "0.0.11");
  expect(plan.versions).toEqual(["0.0.11"]);
  expect(plan.changes.map(change => change.file)).toEqual([".spark/upgrade-notes.md"]);
  expect(existsSync(path.join(root, ".spark/upgrade-notes.md"))).toBe(false);
  expect(plan.manualSteps).toHaveLength(1);
  expect(plan.manualSteps[0].notes).toContain("UPGRADING.md#0011");
  migrateProject(root, "0.0.11", false);
  const notes = readFileSync(path.join(root, ".spark/upgrade-notes.md"), "utf8");
  expect(notes).toContain("<bundle id>/mmkv");
  expect(notes).toContain("<bundle id>/Spark/mmkv");
  expect(planMigrations(root, "0.0.11").versions).toEqual([]);
});

test("0.0.12 records the one-time clean install needed by shared apps", () => {
  const root = app("0.0.12");
  stamp(root, "0.0.11");
  const plan = planMigrations(root, "0.0.12");
  expect(plan.manualSteps.map(step => step.message)).toEqual([expect.stringContaining("updated lockfile")]);
  expect(plan.manualSteps[0].notes).toContain("UPGRADING.md#0012");
  expect(existsSync(path.join(root, ".spark/upgrade-notes.md"))).toBe(false);
  migrateProject(root, "0.0.12", false);
  expect(readFileSync(path.join(root, ".spark/upgrade-notes.md"), "utf8")).toContain("expo-font");
  expect(planMigrations(root, "0.0.12").manualSteps).toEqual([]);
});

test("upgrading invalidates only Spark's old npm archive resolutions, including nested copies", () => {
  const root = app("0.0.11");
  const file = path.join(root, "package-lock.json");
  const resolved = `file:spark-packages/react-native-webview-${"a".repeat(64)}.tgz`;
  const keep = {
    "node_modules/other": { resolved },
    "node_modules/react-native-webview": { resolved: "file:spark-packages/my-webview.tgz" },
    "node_modules/react-native-nitro-modules": { resolved: "https://registry.npmjs.org/nitro.tgz" },
  };
  const lock = { lockfileVersion: 3, packages: { ...keep, "node_modules/expo/node_modules/react-native-webview": { resolved } } };
  writeFileSync(file, JSON.stringify(lock));
  const plan = planMigrations(root, "0.0.12", { fromVersion: "0.0.11" });
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(lock);
  expect(JSON.parse(plan.changes.find(change => change.file === "package-lock.json")!.after!)).toEqual({ lockfileVersion: 3, packages: keep });
  expect(planMigrations(root, "0.0.11", { automatic: true, fromVersion: "0.0.11" }).changes.some(change => change.file === "package-lock.json")).toBe(false);
});
