import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { releaseHome } from "../scripts/release-home.ts";
import { cleanPublishedRunner } from "../scripts/release-workflow.ts";

test.skipIf(process.platform === "win32")("Runner builds reuse private checkout storage and retain signing state until publication", () => {
  const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "release-home-")));
  try {
    const shared = path.join(base, "shared"), home = path.join(base, "user");
    const checkout = path.join(home, "spark");
    mkdirSync(shared);
    mkdirSync(checkout, { recursive: true });
    const dir = releaseHome(checkout, shared, home);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(path.dirname(dir)).toBe(shared);
    expect(releaseHome(home, shared, home)).not.toBe(dir);
    const state = path.join(dir, "sdk-builds/1.0.0/SparkRunner/.spark/packaging");
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, "receipt"), "pending");
    cleanPublishedRunner(dir, { version: "1.0.0", complete: false });
    expect(releaseHome(checkout, shared, home)).toBe(dir);
    expect(existsSync(path.join(state, "receipt"))).toBe(true);
    cleanPublishedRunner(dir, { version: "1.0.0", complete: true });
    expect(existsSync(state)).toBe(false);
    expect(() => releaseHome(checkout, home, home)).toThrow(/outside/);
    chmodSync(dir, 0o755);
    expect(() => releaseHome(checkout, shared, home)).toThrow(/private/);
    rmSync(dir, { recursive: true });
    symlinkSync(home, dir);
    expect(() => releaseHome(checkout, shared, home)).toThrow(/private/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
