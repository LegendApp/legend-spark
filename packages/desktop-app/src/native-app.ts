import { TurboModuleRegistry } from "react-native";
import type { Spec } from "./NativeDesktopApp";
/** The native module behind application APIs and events. On iOS, React Native and Expo take its place. */
export const getNativeApp = (): Spec | null => TurboModuleRegistry.get<Spec>("NativeDesktopApp");
