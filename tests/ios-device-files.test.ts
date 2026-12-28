import { expect, test, vi } from "vitest";
import { deviceFiles } from "../packages/desktop-app/src/ios/device";

const contents = vi.hoisted(() => "a deck \u0000\u00ff");

vi.mock("expo-file-system", () => ({
  File: class {
    bytes = async () => { throw new Error("Missing permission for uri"); };
    open = () => { throw new Error("Missing permission for uri"); };
  },
  Paths: { info: (url: string) => ({ exists: !url.includes("Missing"), isDirectory: false }) },
}));
vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///container/Documents/",
  cacheDirectory: "file:///container/Library/Caches/",
  readAsStringAsync: async (url: string, { position = 0, length }: { position?: number; length?: number }) => {
    if (url.includes("Missing")) throw new Error("not readable");
    return btoa(contents.slice(position, length === undefined ? undefined : position + length));
  },
}));

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

test("a file the app may only read, such as one inside the app, still gives its bytes", async () => {
  expect(text(await deviceFiles.readBytes("/Demo.app/deck.zip"))).toBe(contents);
  expect(text(await deviceFiles.readBytes("/Demo.app/deck.zip", { offset: 2, length: 4 }))).toBe("deck");
});

test("a missing file is reported as missing", async () => {
  await expect(deviceFiles.readBytes("/Missing.zip")).rejects.toMatchObject({ code: "E_NOT_FOUND" });
});
