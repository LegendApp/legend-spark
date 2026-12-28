import { afterEach, beforeEach, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { packArchive } from "../packages/cli/src/pack-archive.ts";
import { macOSSourcePathSettings } from "../packages/cli/src/macos-release.ts";
import { assertNoHomeFolder, filesNamingHome } from "../packages/cli/src/private-paths.ts";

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

test("Windows home folders are found with single, doubled and forward slashes", () => {
  write("a.pdb", Buffer.from("C:\\Users\\sam\\a", "utf16le"));
  write("b.json", JSON.stringify({ file: "C:\\Users\\sam\\b" }));
  write("c.txt", "C:/Users/sam/c");
  expect(filesNamingHome(root, "C:\\Users\\sam")).toHaveLength(3);
});

test("packing stops before it leaves an archive that names the home folder", async () => {
  write("package/package.json", JSON.stringify({ name: "fixture", version: "1.0.0" }));
  write("package/library.a", `${os.homedir()}/.cargo/registry/src/lib.rs`);
  const archive = path.join(root, "out/fixture.tgz");
  await expect(packArchive(path.join(root, "package"), archive)).rejects.toThrow("library.a");
  expect(() => assertNoHomeFolder(path.join(root, "out"))).toThrow("ENOENT");
  write("package/library.a", "/cargo/registry/src/lib.rs");
  await packArchive(path.join(root, "package"), archive);
  expect(filesNamingHome(archive)).toEqual([]);
}, 30000);

test.skipIf(process.platform !== "darwin")("compiled code names its sources relative to the app, or to the home folder", () => {
  const app = path.join(root, "my app"), elsewhere = path.join(root, "store");
  const flags = macOSSourcePathSettings(app, root)[0]!.replace("OTHER_CFLAGS=$(inherited) ", "").split(/(?<=")\s+(?=")/).map(flag => flag.slice(1, -1));
  for (const [folder, expected] of [[app, "a.c"], [elsewhere, "store/a.c"]] as const) {
    mkdirSync(folder);
    writeFileSync(path.join(folder, "a.c"), "#include <stdio.h>\nint main(void) { puts(__FILE__); }\n");
    execFileSync("clang", [...flags, path.join(folder, "a.c"), "-o", path.join(folder, "a")]);
    expect(execFileSync(path.join(folder, "a"), { encoding: "utf8" })).toBe(`${expected}\n`);
  }
});
