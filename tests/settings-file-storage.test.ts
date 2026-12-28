import { expect, test, vi } from "vitest";

const native = vi.hoisted(() => ({ readText: vi.fn() }));
vi.mock("@legendapp/spark-file-system", () => native);
import { fileStorage } from "../packages/settings/src/fileStorage";

test("only a file that doesn't exist counts as missing", async () => {
  native.readText.mockRejectedValueOnce(Object.assign(new Error("gone"), { code: "E_NOT_FOUND" }));
  expect(await fileStorage.read("/data/settings.json")).toBeUndefined();
  for (const code of ["E_PERMISSION", "E_IO", "E_INVALID_DATA"]) {
    native.readText.mockRejectedValueOnce(Object.assign(new Error("busy"), { code }));
    await expect(fileStorage.read("/data/settings.json")).rejects.toMatchObject({ code });
  }
});
