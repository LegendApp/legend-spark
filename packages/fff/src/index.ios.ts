import { scanFiles } from "@legendapp/spark-file-system";
import type { FileFinder as Finder } from "./FFF.nitro";
import { createFactory } from "./text-finder";

export type * from "./FFF.nitro";
export type FileFinder = Finder;
export const FileFinder = createFactory(scanFiles);
