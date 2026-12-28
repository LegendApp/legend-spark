import { Platform } from "react-native";
import { SparkError, invokeNative, parseNativeResult } from "./contracts";
import { getNativeApp } from "./native-app";
/** Internal native transport; each feature supplies its own response validator. */
export async function callAppNative<T>(method: string, validate: (value: unknown) => value is T, args: object = {}): Promise<T> {
  if (!["macos", "windows", "ios"].includes(Platform.OS)) throw new SparkError("E_UNSUPPORTED_PLATFORM", "Application APIs require macOS, Windows or iOS");
  const native = getNativeApp();
  if (!native) throw new SparkError("E_MODULE_UNAVAILABLE", "The application module is unavailable");
  return parseNativeResult(await invokeNative(() => native.call(method, JSON.stringify(args))), validate);
}
