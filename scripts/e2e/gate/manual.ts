import { execFileSync } from "node:child_process";
import path from "node:path";

// Only the five outstanding macOS 27 arm64 checks were reviewed at this revision.
// Keep the other appearance and every other target on the previous release.
const review = "8dbdf0d6a86475fa22712ecdd2ab93078539c823";
const accepted = new Set([
  "flows/app-lifecycle/safe-mode", "flows/menus/macos-items[appearance=light]",
  "flows/sdk/foreground", "flows/sdk/notifications", "flows/system-integration/attention",
]);

const areas: Record<string, string[]> = {
  "app-lifecycle/safe-mode": ["desktop-windows", "window-options"],
  "app-lifecycle/second-instance": ["documents", "file-system"],
  "menus/macos-items": ["native-menu", "context-menu", "desktop-shortcuts"],
  "sdk/foreground": ["system", "file-dialog", "file-system", "desktop-windows"],
  "sdk/notifications": ["notifications", "system"],
  "system-integration/attention": ["system", "tray"],
  "dialogs/expo-document-picker": ["file-dialog", "file-system", "expo-compat"],
  "native-controls/popover": ["ui", "desktop-windows"],
};

export function manualReview(repo: string, commit: string, target: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    if (!target.startsWith("macos-") || git("rev-parse", "--is-shallow-repository") !== "false") return;
    const release = git("describe", "--tags", "--match", "v[0-9]*", "--abbrev=0", commit + "^");
    if (!/^v\d+\.\d+\.\d+$/.test(release)) return;
    // Version stamping alone does not change runtime behavior.
    const versionLine = String.raw`^[[:space:]]*(("version"|"@legendapp/spark(-[a-z0-9-]+)?"):[[:space:]]*|export const VERSION = )"[0-9]+\.[0-9]+\.[0-9]+(-[[:alnum:].-]+)?"[,;]?$`;
    const changes = (base: string) => git("diff", "--no-renames", "--name-only", "-z", "-I", versionLine, base, commit, "--").split("\0");
    const sinceRelease = changes(release);
    const reviewed = target === "macos-27/arm64" && release === "v0.0.11" && git("merge-base", review, commit) === review;
    const sinceReview = reviewed ? changes(review) : undefined;
    return reviewChanges(release, sinceRelease, sinceReview);
  } catch {
    // Missing tags, incomplete history or a failed comparison require evidence.
    return;
  }
}

export function reviewChanges(release: string, sinceRelease: string[], sinceReview?: string[]) {
  return (id: string) => {
    const flow = id.replace(/^flows\//, "").split("[")[0]!;
    const packages = areas[flow];
    if (!packages) return;
    const paths = [
      "e2e/flows/" + flow + ".yaml", "examples/kitchen-sink/**", "scripts/e2e/gui.*",
      "patches/**", "package.json", "bun.lock",
      ...["desktop-host", "desktop-app", "config-plugin", "cli", "desktop", ...packages].map(name => "packages/" + name + "/**"),
    ];
    const useReview = sinceReview && accepted.has(id);
    if ((useReview ? sinceReview : sinceRelease).some(file =>
      !file.endsWith(".md") && paths.some(pattern => path.matchesGlob(file, pattern)))) return;
    return useReview ? review : release;
  };
}
