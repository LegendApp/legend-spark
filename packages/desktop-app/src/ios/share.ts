import { requireOptionalNativeModule } from "expo-modules-core";
import { SparkError } from "../contracts";
import { fileURL } from "./paths";

export const canShare = () => !!requireOptionalNativeModule("ExpoSharing");

/** Resolves once the share sheet is up. expo-sharing never settles after some canceled actions, so its result is no use. */
export async function shareFile(path: string): Promise<void> {
  let sharing: typeof import("expo-sharing");
  try { sharing = require("expo-sharing"); }
  catch (cause) { throw new SparkError("E_MODULE_UNAVAILABLE", "Sharing a file on iOS requires expo-sharing", { cause }); }
  await Promise.race([sharing.shareAsync(fileURL(path)), new Promise<void>(resolve => { setTimeout(resolve, 600); })]);
}
