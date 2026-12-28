import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, TurboModuleRegistry: { get: () => null } }));
import { registerFileProvider, type FileProvider } from "../packages/file-system/src/ios/provider";
import { createFileSystem } from "../packages/file-system/src/ios/system";
import { memoryFiles } from "./memory-files";

let registered: { remove(): void } | undefined;
afterEach(() => { registered?.remove(); registered = undefined; });
function setup(files: Record<string, string | null> = {}, server?: Record<string, string | null>) {
  const device = memoryFiles(files);
  const remote = server && memoryFiles(server);
  if (remote) registered = registerFileProvider("nas", remote.provider);
  let active = true;
  let onActive = () => {};
  const fs = createFileSystem({
    device: device.provider, container: () => "/app", isPresent: () => false,
    foreground: { isActive: () => active, onActive: listener => { onActive = listener; } },
  });
  return { fs, device, remote, setActive(value: boolean) { active = value; if (value) onActive(); } };
}
const code = (value: string) => expect.objectContaining({ code: value });

describe("writeTextIfUnchanged", () => {
  test("leaves a file that changed since it was read", async () => {
    const { fs } = setup({ "/a.md": "theirs" });
    expect(await fs.writeTextIfUnchanged("/a.md", "mine", "new")).toEqual({ written: false });
    expect(await fs.readText("/a.md")).toBe("theirs");
  });
  test("lets only one of two simultaneous saves win", async () => {
    const { fs } = setup({ "/a.md": "base" });
    const results = await Promise.all([fs.writeTextIfUnchanged("/a.md", "base", "one"), fs.writeTextIfUnchanged("/a.md", "base", "two")]);
    expect(results).toEqual([{ written: true }, { written: false }]);
    expect(await fs.readText("/a.md")).toBe("one");
  });
  test("a failed save does not block the next one", async () => {
    const { fs, device } = setup({ "/a.md": "base" });
    device.failNext("writeBytes");
    await expect(fs.writeTextIfUnchanged("/a.md", "base", "one")).rejects.toEqual(code("E_NATIVE"));
    expect(await fs.writeTextIfUnchanged("/a.md", "base", "two")).toEqual({ written: true });
  });
});

describe("copy, move and remove", () => {
  test("never replaces or merges by accident", async () => {
    const { fs } = setup({ "/a.md": "a", "/b.md": "b", "/folder/c.md": "c" });
    await expect(fs.move("/a.md", "/b.md")).rejects.toEqual(code("E_ALREADY_EXISTS"));
    await expect(fs.copy("/folder", "/folder/inside")).rejects.toEqual(code("E_INVALID_ARGUMENT"));
    await expect(fs.move("/a.md", "/nowhere/a.md")).rejects.toEqual(code("E_NOT_FOUND"));
    await expect(fs.remove("/folder")).rejects.toEqual(code("E_NOT_EMPTY"));
    await fs.remove("/missing");
  });
  test("puts the old file back when replacing it fails", async () => {
    const { fs, device } = setup({ "/a.md": "a", "/b.md": "b" });
    device.failNext("move /b.md");
    await expect(fs.copy("/a.md", "/b.md", { overwrite: true })).rejects.toEqual(code("E_NATIVE"));
    expect(await fs.readText("/b.md")).toBe("b");
    expect(device.paths()).toEqual(["/a.md", "/b.md"]);
  });
  test("refuses to trash a file that changed after the reader chose it", async () => {
    const { fs, device } = setup({ "/a.md": "a" });
    const { identity } = await fs.stat("/a.md");
    await fs.writeText("/a.md", "newer");
    await expect(fs.trash("/a.md", { expectedIdentity: identity })).rejects.toEqual(code("E_BUSY"));
    await fs.trash("/a.md");
    expect(device.paths()).toEqual(["/Trash/a.md"]);
  });
});

describe("file providers", () => {
  test("a scheme's paths go to its provider, and results keep the scheme", async () => {
    const { fs, device, remote } = setup({ "/a.md": "device" }, { "/a.md": "server", "/dir/b.md": "b" });
    // Joining with a path helper can collapse the slashes.
    for (const path of ["nas:///a.md", "nas:/a.md", "/nas:/a.md"]) expect(await fs.readText(path)).toBe("server");
    await fs.writeText("nas:///a.md", "edited");
    expect(await fs.readText("/a.md")).toBe("device");
    expect((await fs.listEntries("nas:///dir")).map(({ path }) => path)).toEqual(["nas:///dir/b.md"]);
    await fs.copy("nas:///dir", "/copied");
    expect(device.paths()).toEqual(["/a.md", "/copied/b.md"]);
    expect(remote!.paths()).toEqual(["/a.md", "/dir/b.md"]);
  });
  test("a scheme has one owner and stops working with it", async () => {
    const { fs, remote } = setup({}, { "/a.md": "server" });
    expect(() => registerFileProvider("nas", remote!.provider)).toThrow(expect.objectContaining({ code: "E_ALREADY_EXISTS" }));
    for (const scheme of ["NAS", "file", "", "sandbox"]) expect(() => registerFileProvider(scheme, {} as FileProvider)).toThrow(expect.objectContaining({ code: "E_INVALID_ARGUMENT" }));
    registered!.remove();
    await expect(fs.readText("nas:///a.md")).rejects.toEqual(code("E_INVALID_ARGUMENT"));
  });
});

test("streams chunks in and out", async () => {
  const { fs } = setup({});
  expect(await fs.writeChunks("/a", [new Uint8Array([1, 2]), new Uint8Array([3])])).toBe(3);
  const read: number[] = [];
  for await (const chunk of fs.readChunks("/a", { chunkSize: 2 })) read.push(...chunk);
  expect(read).toEqual([1, 2, 3]);
  await expect(fs.writeChunks("/a", [], { mode: "createNew" })).rejects.toEqual(code("E_ALREADY_EXISTS"));
});

describe("scanFiles", () => {
  const files = { "/r/b.MD": "b", "/r/a.txt": "a", "/r/.hidden.md": "h", "/r/sub/c.md": "c", "/r/Thing.app/d.md": "d" };
  test("filters by extension and skips hidden files and packages", async () => {
    const { fs } = setup(files);
    const found: string[] = [];
    const result = await fs.scanFiles(["/r", "/gone"], { extensions: ["md"], onBatch: batch => { found.push(...batch.files.map(file => file.relativePath)); } });
    expect(found).toEqual(["b.MD", "sub/c.md"]);
    expect(result).toMatchObject({ totalFiles: 2, totalRoots: 2, errors: [expect.stringContaining("/gone")] });
  });
  test("stops when aborted", async () => {
    const { fs } = setup(files);
    await expect(fs.scanFiles(["/r"], { signal: AbortSignal.abort() })).rejects.toEqual(code("E_ABORTED"));
  });
});

describe("watch", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  test("hears this app's writes at once and other changes on the next poll, once each", async () => {
    const { fs, device } = setup({ "/d/a.md": "a" });
    const seen = vi.fn();
    const watcher = await fs.watch("/d/a.md", seen);
    await fs.writeText("/d/a.md", "b");
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).toHaveBeenCalledTimes(1);
    await device.provider.writeText("/d/a.md", "outside");
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).toHaveBeenCalledTimes(2);
    await watcher.remove();
    await fs.writeText("/d/a.md", "c");
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen).toHaveBeenCalledTimes(2);
  });
  test("a folder watch finds deep changes when the app returns", async () => {
    const { fs, device, setActive } = setup({ "/d/sub/a.md": "a" });
    const seen = vi.fn();
    await fs.watch("/d", seen, { recursive: true });
    setActive(false);
    await device.provider.writeText("/d/sub/a.md", "outside");
    setActive(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
