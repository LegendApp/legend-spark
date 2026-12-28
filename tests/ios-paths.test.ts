import { describe, expect, test } from "vitest";
import { fromStoredPath, localPath, normalizePath, relocate, safeFileName, toStoredPath, uniqueName } from "../packages/desktop-app/src/ios/paths";

const container = (id: string) => `/var/mobile/Containers/Data/Application/${id}`;
const old = container("11111111-2222-3333-4444-555555555555");
const current = container("AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE");

test("reads paths and file URLs", () => {
  expect(localPath("/a//b/../c/")).toBe("/a/c");
  expect(localPath("file:///a/My%20Notes.md")).toBe("/a/My Notes.md");
  for (const value of ["a.md", "", "file://host/a", "https://a", "/a\0"]) expect(() => localPath(value)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
});

test("a path cannot climb above the root", () => {
  expect(normalizePath("/../../etc/./hosts")).toBe("/etc/hosts");
});

test("stored paths follow the app to its new container", () => {
  const stored = toStoredPath(`${old}/Documents/Notes.md`, old);
  expect(stored).toBe("sandbox:/Documents/Notes.md");
  expect(fromStoredPath(stored, current)).toBe(`${current}/Documents/Notes.md`);
  expect(fromStoredPath(`${old}/Documents/Notes.md`, current)).toBe(`${current}/Documents/Notes.md`);
  expect(toStoredPath("nas:///projects/a.md", current)).toBe("nas:///projects/a.md");
  expect(fromStoredPath("nas:///projects/a.md", current)).toBe("nas:///projects/a.md");
});

test("only a path that leads nowhere follows the app", () => {
  const isPresent = (path: string) => path.endsWith("Here.md");
  expect(relocate(`${old}/Documents/Here.md`, current, isPresent)).toBe(`${old}/Documents/Here.md`);
  expect(relocate(`${old}/Documents/Gone.md`, current, isPresent)).toBe(`${current}/Documents/Gone.md`);
  // iOS also spells the app's own container with /private in front.
  expect(relocate(`/private${current}/Documents/Here.md`, current, isPresent)).toBe(`${current}/Documents/Here.md`);
});

test("names new files safely", async () => {
  const taken = new Set(["Notes.md", "Notes 2.md"]);
  expect(await uniqueName("Notes.md", async name => taken.has(name))).toBe("Notes 3.md");
  expect(safeFileName("../a/b:c")).toBe("-a-b-c");
  expect(safeFileName("...")).toBe("Untitled");
});
