import type { FileFinder as Finder } from "./FFF.nitro";
import { listFiles } from "./list-files";
import { createFactory } from "./text-finder";

export type * from "./FFF.nitro";
export type FileFinder = Finder;
export const FileFinder = createFactory(listFiles);
