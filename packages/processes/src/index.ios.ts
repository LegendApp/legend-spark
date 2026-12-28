import { SparkError, type Availability } from "@legendapp/spark-desktop-app/src/contracts";
import { getProcessProvider, type ProcessProvider } from "./provider";
import type { ProcessHandle, ProcessOptions, ProcessResult, RunCommandOptions } from "./types";
export type * from "./types";

/** Changes when the app registers or removes a process provider. */
export function getProcessAvailability(): Availability {
  return getProcessProvider() ? { available: true } : { available: false, reason: "host-restriction" };
}
function provider(): ProcessProvider {
  const value = getProcessProvider();
  if (!value) throw new SparkError("E_UNAVAILABLE", "iOS cannot run programs; register a process provider that runs them elsewhere");
  return value;
}
function requireOptions(options: ProcessOptions) {
  if (!options?.target || typeof options.target !== "object") throw new SparkError("E_INVALID_ARGUMENT", "Expected process options with a target");
  if (options.signal?.aborted) throw new SparkError("E_ABORTED", "Process launch was aborted");
}
export async function resolveCommand(name: string): Promise<string | null> { return provider().resolveCommand(name); }
export async function spawn(options: ProcessOptions): Promise<ProcessHandle> { requireOptions(options); return provider().spawn(options); }
export async function runCommand(options: RunCommandOptions): Promise<ProcessResult> {
  requireOptions(options);
  const host = provider();
  if (host.runCommand) return host.runCommand(options);
  const child = await host.spawn(options);
  try { await child.closeInput(); return await child.exited; }
  catch (error) {
    try { await child.terminate(); }
    catch (cleanup) { throw new SparkError("E_NATIVE", "Command and termination failed", { cause: new AggregateError([error, cleanup]) }); }
    throw error;
  }
}
