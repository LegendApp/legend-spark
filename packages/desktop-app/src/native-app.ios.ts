import { requireOptionalNativeModule } from "expo-modules-core";
import { AppState, DeviceEventEmitter, Linking } from "react-native";
import type { Spec } from "./NativeDesktopApp";
import type { AppContext } from "./api";
import { SparkError } from "./contracts";
import { importIntoDocuments } from "./ios/import";
import { fileURL, localPath } from "./ios/paths";
declare const __DEV__: boolean;

// NativeEventEmitter listens on DeviceEventEmitter, so events.ts receives these as it would from a native module.
const emit = (event: { type: string; [key: string]: unknown }) => DeviceEventEmitter.emit("desktop", event);

let observing = false;
function observeState() {
  if (observing) return;
  observing = true;
  let active = AppState.currentState === "active";
  AppState.addEventListener("change", state => {
    if (active === (state === "active")) return;
    active = !active;
    emit({ type: active ? "activate" : "deactivate" });
  });
}

function context(): AppContext {
  const app = requireOptionalNativeModule<{ applicationId: string; applicationName: string; nativeApplicationVersion: string }>("ExpoApplication");
  if (!app) throw new SparkError("E_MODULE_UNAVAILABLE", "The app context on iOS requires expo-application");
  return {
    projectId: app.applicationId, name: app.applicationName, version: app.nativeApplicationVersion, launchArguments: [],
    runtime: { mode: __DEV__ ? "dev" : "release", modules: {} }, launch: { safeMode: null, relaunched: false, instance: "primary" },
  };
}

type OpenEvent = { type: "openURL" | "openFile"; id: string; url: string };
const requests: OpenEvent[] = [];
let queue = Promise.resolve();
let sequence = 0;
/** One at a time, so files opened together keep their order. */
function receive(url: string) {
  const id = `open-${++sequence}`;
  queue = queue.then(async () => {
    let event: OpenEvent = { type: "openURL", id, url };
    if (/^file:/i.test(url)) {
      event = { ...event, type: "openFile" };
      // After a failed import the app gets the original path, and its own open error tells the user.
      try { event.url = fileURL(await importIntoDocuments(localPath(url))); } catch (cause) { console.error(cause); }
    }
    requests.push(event);
    if (requests.length > 50) requests.shift();
    emit(event);
  });
}
let receiving: Promise<void> | undefined;
function startReceiving() {
  return receiving ??= (async () => {
    const launch = await Linking.getInitialURL(), launchedAt = Date.now();
    if (launch) receive(launch);
    // iOS can deliver the launch URL a second time, as an event.
    Linking.addEventListener("url", ({ url }) => { if (url !== launch || Date.now() - launchedAt > 3000) receive(url); });
  })().catch(cause => { receiving = undefined; throw cause; });
}
async function pendingURLs() {
  await startReceiving();
  await queue;
  return requests;
}

const methods: Partial<Record<string, () => unknown>> = { context, pendingURLs };
const app: Pick<Spec, "call" | "addListener" | "removeListeners"> = {
  async call(method) {
    const run = Object.hasOwn(methods, method) ? methods[method] : undefined;
    if (!run) throw new SparkError("E_UNSUPPORTED_PLATFORM", "iOS controls when an app starts, quits, hides and comes to the front");
    return JSON.stringify(await run());
  },
  addListener: observeState,
  removeListeners() {},
};
export const getNativeApp = () => app as Spec;
