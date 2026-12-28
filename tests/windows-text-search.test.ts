import { expect, test, vi } from "vitest";

const files: Record<string, string> = {
  "C:\\work\\b.md": "Find me", "C:\\work\\.env": "find", "C:\\work\\src\\a.ts": "one\nfind",
  "C:\\work\\node_modules\\x.js": "find", "C:\\work\\.git\\HEAD": "find", "C:\\work\\src\\node_modules\\y.js": "find", "C:\\work\\private\\z": "find",
};
const listed: string[] = [];
let changed: (() => void) | undefined;
vi.mock("@legendapp/spark-file-system", () => ({
  async listEntries(folder: string) {
    listed.push(folder);
    if (folder.endsWith("private") || folder === "C:\\gone") throw new Error("denied");
    const names = new Set(Object.keys(files).filter(path => path.startsWith(`${folder}\\`)).map(path => path.slice(folder.length + 1).split("\\")[0]!));
    return [...names, "link"].sort().map(name => ({ name, path: `${folder}\\${name}`, type: name === "link" ? "symlink" : files[`${folder}\\${name}`] === undefined ? "directory" : "file" }));
  },
  readText: async (path: string) => files[path],
  stat: async (path: string) => files[path] === undefined ? { type: "directory", size: 0, modifiedAt: 0 } : { type: "file", size: files[path]!.length, modifiedAt: 2000 },
  async watch(_path: string, listener: () => void) { changed = listener; return { async remove() { changed = undefined; } }; },
}));
import { FileFinder } from "../packages/fff/src/index.windows";

test("Windows searches text, skipping links and the folders of Git and npm", async () => {
  const finder = await FileFinder.create({ basePath: "C:\\work" });
  const { items, totalFiles } = await finder.multiGrep({ patterns: ["find"] });
  expect(items.map(({ relativePath, lineNumber }) => [relativePath, lineNumber])).toEqual([[".env", 1], ["b.md", 1], ["src/a.ts", 2]]);
  expect(totalFiles).toBe(3);
  expect(listed.some(folder => /node_modules|\.git$/.test(folder))).toBe(false);

  files["C:\\work\\new.md"] = "find";
  changed!();
  expect((await finder.multiGrep({ patterns: ["find"] })).items).toHaveLength(4);
  await finder.close();
  expect(changed).toBeUndefined();
  await expect(finder.multiGrep({ patterns: ["find"] })).rejects.toMatchObject({ code: "E_CLOSED" });
  await expect(finder.fileSearch("a", {} as never)).rejects.toMatchObject({ code: "E_UNSUPPORTED_PLATFORM" });
  await expect(FileFinder.create({ basePath: "C:\\gone" })).rejects.toThrow("denied");
  expect(changed).toBeUndefined();
  await expect(FileFinder.create({ basePath: "C:\\work\\b.md" })).rejects.toMatchObject({ code: "E_INVALID_ARGUMENT" });
});
