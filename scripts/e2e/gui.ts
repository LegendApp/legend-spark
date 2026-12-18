import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { KitchenSinkApp } from "./kitchen-sink.ts";

// The keys are complete gate run IDs, including the matrix dimension where applicable.
const checks = new Map([
  ["flows/menus/macos-items[appearance=light]", "menu-light"],
  ["flows/menus/macos-items[appearance=dark]", "menu-dark"],
  ["flows/app-lifecycle/second-instance", "second-instance"],
  ["flows/native-controls/popover", "popover"],
  ["flows/dialogs/expo-document-picker", "picker"],
]);

// The menu bar follows the macOS login even when the app overrides its appearance.
export function guiChecks(appearance?: "dark" | "light") {
  const selected = new Map(checks);
  if (appearance) selected.delete(`flows/menus/macos-items[appearance=${appearance === "dark" ? "light" : "dark"}]`);
  return selected;
}

export async function checkGUI(artifact: string, check: string) {
  const work = mkdtempSync(path.join(tmpdir(), "spark-gui-"));
  const app = new KitchenSinkApp(artifact);
  try {
    const fixture = path.join(work, path.basename(work) + ".txt");
    writeFileSync(fixture, "Kitchen Sink\n");
    await app.open();
    const { executable } = app.isolatedLaunch();
    const args = [executable, check, fixture, path.resolve(import.meta.dirname, "../../e2e/fixtures/docs/notes.md")];
    return execFileSync("xcrun", ["swift", path.join(import.meta.dirname, "gui.swift"), ...args], { encoding: "utf8" }).trim();
  } finally {
    try { await app.close(); } finally { rmSync(work, { recursive: true, force: true }); }
  }
}

if (import.meta.main) {
  const [artifact, ...checks] = process.argv.slice(2);
  const available = ["safe-flag", "focus", ...checks.values()];
  if (!artifact || !checks.length || checks.some(check => !available.includes(check)))
    throw new Error("usage: bun scripts/e2e/gui.ts <Release.app> <check>... (" + available.join(", ") + ")");
  for (const check of checks) {
    try { console.log(check, await checkGUI(artifact, check)); }
    catch (error) { console.error(check, (error as Error).message); process.exitCode = 1; }
  }
}
