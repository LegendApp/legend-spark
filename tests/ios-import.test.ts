import { beforeEach, expect, test, vi } from "vitest";
import { importIntoDocuments as importPath, isImportedCopy } from "../packages/desktop-app/src/ios/import";
import { memoryFiles } from "./memory-files";

const container = "/var/mobile/Containers/Data/Application/00000000-0000-0000-0000-000000000000";
const documents = `${container}/Documents`;
let files: ReturnType<typeof memoryFiles>;

vi.mock("../packages/desktop-app/src/ios/device", () => ({
  containerPath: () => container,
  documentsPath: () => documents,
  isPresent: (path: string) => files.paths().includes(path),
  deviceFiles: new Proxy({}, { get: (_target, method) => files.provider[method as keyof typeof files.provider] }),
}));
/** The path, and whether Spark counts it as a copy. */
async function importIntoDocuments(source: string) {
  const path = await importPath(source);
  return isImportedCopy(path) ? { path, copied: true } : { path };
}

beforeEach(() => {
  files = memoryFiles({
    [`${documents}/Mine.md`]: "mine",
    [`${documents}/Inbox/Mail.md`]: "mail",
    [`${container}/Library/Caches/Picked.md`]: "picked",
    [`${container}/Library/Caches/Mine.md`]: "mine",
    "/files/Note.md": "note",
    "/files/Mine.md": "other",
  });
});

test("a file from outside is copied, also when the same copy is already there", async () => {
  const opened = { path: `${documents}/Note.md`, copied: true };
  expect(await importIntoDocuments("/files/Note.md")).toEqual(opened);
  expect(await importIntoDocuments("/files/Note.md")).toEqual(opened);
  expect(files.paths()).toContain("/files/Note.md");
});

test("a copy never replaces a different file of the same name", async () => {
  const { path, copied } = await importIntoDocuments("/files/Mine.md");
  expect(copied).toBe(true);
  expect(path).not.toBe(`${documents}/Mine.md`);
  expect(await files.provider.readText(`${documents}/Mine.md`)).toBe("mine");
  expect(await files.provider.readText(path)).toBe("other");
  // Opened again, it is the copy made the first time.
  expect(await importIntoDocuments("/files/Mine.md")).toEqual({ path, copied: true });
});

test("a file in another app's folder is that app's file, even when this app has one of the same name", async () => {
  const theirs = "/private/var/mobile/Containers/Data/Application/11111111-2222-3333-4444-555555555555/Documents/Mine.md";
  await files.provider.mkdir(theirs.slice(0, theirs.lastIndexOf("/")), { recursive: true });
  await files.provider.writeText(theirs, "theirs");
  const { path, copied } = await importIntoDocuments(theirs);
  expect(copied).toBe(true);
  expect(await files.provider.readText(path)).toBe("theirs");
  expect(await files.provider.readText(theirs)).toBe("theirs");
  expect(await files.provider.readText(`${documents}/Mine.md`)).toBe("mine");
});

test("files left by another app or the picker move into Documents and count as copies", async () => {
  expect(await importIntoDocuments(`${documents}/Inbox/Mail.md`)).toEqual({ path: `${documents}/Mail.md`, copied: true });
  expect(await importIntoDocuments(`${container}/Library/Caches/Picked.md`)).toEqual({ path: `${documents}/Picked.md`, copied: true });
});

test("the app's own files are not copies", async () => {
  expect(await importIntoDocuments(`${documents}/Mine.md`)).toEqual({ path: `${documents}/Mine.md` });
  // The picker returns a temporary copy of the app's own file too.
  expect(await importIntoDocuments(`${container}/Library/Caches/Mine.md`)).toEqual({ path: `${documents}/Mine.md` });
});
