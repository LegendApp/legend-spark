import { requireOptionalNativeModule } from "expo-modules-core";
import { Appearance, DeviceEventEmitter, Dimensions } from "react-native";
import { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import type { Spec } from "./NativeDesktopSystem";

const keepAwakeTag = (id: number) => `spark-${id}`;
function keepAwake() {
  const native = requireOptionalNativeModule<{ activate(tag: string): Promise<boolean>; deactivate(tag: string): Promise<boolean> }>("ExpoKeepAwake");
  if (!native) throw new SparkError("E_MODULE_UNAVAILABLE", "Preventing sleep on iOS requires expo-keep-awake");
  return native;
}

let nextSleep = 0;
let stopObserving = () => {};
const observers = new Set<string>();
const emit = (type: string) => DeviceEventEmitter.emit("desktop", { type });

const methods: Record<string, (args: { id: never; kind: string }) => unknown> = {
  async preventSleep({ kind }) {
    if (kind === "system") throw new SparkError("E_UNSUPPORTED_OPTION", "iOS can keep the screen on, but not the device awake in the background");
    const id = ++nextSleep;
    await keepAwake().activate(keepAwakeTag(id));
    return id;
  },
  async allowSleep({ id }) { await keepAwake().deactivate(keepAwakeTag(id)); return null; },
  // iOS does not tell apps about sleep, locking or power. One pair of listeners serves every observer.
  observe({ id }) {
    if (!observers.size) {
      const appearance = Appearance.addChangeListener(() => emit("appearanceChanged"));
      const displays = Dimensions.addEventListener("change", () => emit("displaysChanged"));
      stopObserving = () => { appearance.remove(); displays.remove(); };
    }
    observers.add(id);
    return null;
  },
  unobserve({ id }) {
    if (observers.delete(id) && !observers.size) stopObserving();
    return null;
  },
};

const system: Pick<Spec, "call"> = {
  async call(method, args) {
    const run = Object.hasOwn(methods, method) ? methods[method] : undefined;
    if (!run) throw new SparkError("E_UNSUPPORTED_PLATFORM", "iOS does not offer this system API to apps");
    return JSON.stringify(await run(JSON.parse(args)));
  },
};
export default system as Spec;
