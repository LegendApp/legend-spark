import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { macOSSourcePathSettings } from "../packages/cli/src/macos-release.ts";
import { assertNoHomeFolder, filesNamingHome } from "../scripts/private-paths.ts";

const home = "/Users/sam";
let root: string;
beforeEach(() => { root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "spark-private-paths-"))); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });
const write = (file: string, content: string | Buffer) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
};

test("the home folder is found in text, binaries, links and compressed files", () => {
  const name = path.basename(root);
  write("clean.txt", "/Users/samantha/a /Users/runner/b /Users/sam.old/c");
  expect(filesNamingHome(root, home)).toEqual([]);
  write("text.js", `const file = "${home}/project/index.js";`);
  write("end.txt", home);
  write("binary", Buffer.concat([Buffer.from([0, 255]), Buffer.from(`${home}/.cargo\0`)]));
  write("wide", Buffer.from(`${home}/project`, "utf16le"));
  write("log.gz", gzipSync(`${home}/log`));
  symlinkSync(`${home}/target`, path.join(root, "link"));
  write("inner/deep/file.txt", `${home}/x`);
  for (const [archive, args] of [["one.tgz", ["-czf"]], ["two.zip", ["-a", "-cf"]]] as const) execFileSync("tar", [...args, path.join(root, archive), "-C", path.join(root, "inner"), "deep"]);
  rmSync(path.join(root, "inner"), { recursive: true });
  expect(filesNamingHome(root, home).sort()).toEqual(["binary", "end.txt", "link", "log.gz", "one.tgz/deep/file.txt", "text.js", "two.zip/deep/file.txt", "wide"].map(file => `${name}/${file}`));
  expect(() => assertNoHomeFolder(root, home)).toThrow(`${name} contains your home folder's path, in 8 files:\n- ${name}/binary`);
  expect(filesNamingHome(root, "/")).toEqual([]);
});

test("Windows home folders are found with single, doubled and forward slashes, in any case", () => {
  write("a.pdb", Buffer.from("C:\\Users\\sam\\a", "utf16le"));
  write("b.json", JSON.stringify({ file: "C:\\Users\\sam\\b" }));
  write("c.txt", "C:/Users/sam/c");
  write("d.dll", "c:\\users\\Sam\\d");
  write("other.txt", "C:\\Users\\Samantha\\e");
  expect(filesNamingHome(root, "C:\\Users\\sam")).toHaveLength(4);
});

afterEach(() => { vi.unstubAllEnvs(); });

test("only Spark's distribution Runner remaps source paths", () => {
  vi.stubEnv("SPARK_RELEASE_REVISION", undefined);
  expect(macOSSourcePathSettings(root, "go")).toEqual([]);
  vi.stubEnv("SPARK_RELEASE_REVISION", "a".repeat(40));
  for (const mode of ["release", "preview", "dev"]) expect(macOSSourcePathSettings(root, mode)).toEqual([]);
  expect(macOSSourcePathSettings(root, "go")).toContain("SWIFT_UPCOMING_FEATURE_CONCISE_MAGIC_FILE=YES");
});

test.skipIf(process.platform !== "darwin")("distributed Runner names its sources relative to the app or home folder", () => {
  vi.stubEnv("SPARK_RELEASE_REVISION", "a".repeat(40));
  const app = path.join(root, "my app"), elsewhere = path.join(root, "store");
  const flags = macOSSourcePathSettings(app, "go", root)[0]!.replace(/^OTHER_CFLAGS=| \$\(inherited\)$/g, "").split(/(?<=")\s+(?=")/).map(flag => flag.slice(1, -1));
  for (const [folder, expected] of [[app, "a.c"], [elsewhere, "store/a.c"]] as const) {
    mkdirSync(folder);
    writeFileSync(path.join(folder, "a.c"), "#include <stdio.h>\nint main(void) { puts(__FILE__); }\n");
    execFileSync("clang", [...flags, path.join(folder, "a.c"), "-o", path.join(folder, "a")]);
    expect(execFileSync(path.join(folder, "a"), { encoding: "utf8" })).toBe(`${expected}\n`);
  }
});
