import { expect, test, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, TurboModuleRegistry: { get: () => null } }));
import { createTextSearch, matchLines, plainMatcher } from "../packages/fff/src/text-search";
import { createFileSystem } from "../packages/file-system/src/ios/system";
import { memoryFiles } from "./memory-files";

test("counts offsets in UTF-8 bytes", () => {
  const text = "héé\n🌍 Find me, find\r\n";
  const [match] = matchLines(text, plainMatcher(["find"]));
  expect(match).toMatchObject({ lineNumber: 2, lineContent: "🌍 Find me, find", byteOffset: 6, col: 5, matchRanges: [{ start: 5, end: 9 }, { start: 14, end: 18 }] });
  expect(new TextDecoder().decode(new TextEncoder().encode(text).slice(match.byteOffset + match.col, match.byteOffset + match.col + 4))).toBe("Find");
});

test("a capital makes the search exact, and symbols are plain text", () => {
  expect(matchLines("find\nFind", plainMatcher(["Find"]))).toHaveLength(1);
  expect(matchLines("a.b\naxb", plainMatcher(["a.b"]))).toHaveLength(1);
});

test("pages by whole files until nothing is left", async () => {
  const { provider } = memoryFiles({ "/n/a.md": "x\nx", "/n/b.md": "none", "/n/c.md": "x", "/n/node_modules/d.md": "x" });
  const fs = createFileSystem({ device: provider, container: () => "/app", isPresent: () => false, foreground: { isActive: () => true, onActive() {} } });
  const search = createTextSearch(fs, "/n");
  const first = await search.grep({ patterns: ["x"], pageSize: 1 });
  expect(first.items.map(item => item.relativePath)).toEqual(["a.md", "a.md"]);
  const second = await search.grep({ patterns: ["x"], pageSize: 1, cursor: first.nextCursor });
  expect(second.items.map(item => item.relativePath)).toEqual(["c.md"]);
  expect(second.nextCursor).toBeUndefined();
  await fs.writeText("/n/e.md", "x");
  search.markStale();
  expect((await search.grep({ patterns: ["x"] })).items).toHaveLength(4);
});
