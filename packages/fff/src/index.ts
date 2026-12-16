import { NitroModules } from "react-native-nitro-modules";
import type { FffFactory, FileFinder as Finder } from "./FFF.nitro";

export type * from "./FFF.nitro";
export type FileFinder = Finder;
export const FileFinder = NitroModules.createHybridObject<FffFactory>("FffFactory");
