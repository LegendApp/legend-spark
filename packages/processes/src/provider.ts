import { Platform } from "react-native";
import { SparkError, type Subscription } from "@legendapp/spark-desktop-app/src/contracts";
import type { ProcessHandle, ProcessOptions, ProcessResult } from "./types";

/** Runs programs for `@legendapp/spark/processes` on iOS, which cannot start any itself, for example on a paired computer. */
export interface ProcessProvider {
  /** The program's path, in the form the provider's spawn accepts, or null when it is not installed. */
  resolveCommand(name: string): Promise<string | null>;
  /** Handles every option, including input, timeoutMs, signal, captureLimitBytes and onOutput, as Spark documents it. */
  spawn(options: ProcessOptions): Promise<ProcessHandle>;
  /** Runs a program to its end in one round trip. Without it, runCommand uses spawn. */
  runCommand?(options: ProcessOptions): Promise<ProcessResult>;
}

let current: ProcessProvider | undefined;
export const getProcessProvider = () => current;

/** Makes `@legendapp/spark/processes` available on iOS until the registration is removed. One provider can be registered at a time. */
export function registerProcessProvider(provider: ProcessProvider): Subscription {
  if (Platform.OS !== "ios") throw new SparkError("E_UNSUPPORTED_PLATFORM", "Process providers require iOS");
  if (typeof provider?.resolveCommand !== "function" || typeof provider.spawn !== "function") throw new SparkError("E_INVALID_ARGUMENT", "Expected a process provider");
  if (current) throw new SparkError("E_ALREADY_EXISTS", "A process provider is already registered");
  current = provider;
  return { remove() { if (current === provider) current = undefined; } };
}
