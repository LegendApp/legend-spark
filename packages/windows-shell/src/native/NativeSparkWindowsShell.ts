import { type TurboModule, TurboModuleRegistry } from "react-native";

/** `windows/SparkWindowsShell`. Objects cross as JSON, described where `shell.ts` parses them. */
export interface Spec extends TurboModule {
  /** What `FixedVersion.h` left out and why, or an empty text. */
  readonly getMissingFixes: () => string;
  /** Read synchronously, so the first frame has the user's colors. */
  readonly getTheme: () => string;
  /** "light" or "dark" when the window has an appearance of its own, or an empty text. */
  readonly getWindowAppearance: (windowId: string) => string;
  /** The `chrome` that `configureTitleBar` got last, or the host's for the main window. An empty text for a window with the system's title bar. */
  readonly getWindowChrome: (windowId: string) => string;
  /** The window with this ID if the user can see and use it, or for an empty text the front window that they can. An empty text if there is none. */
  readonly findUsableWindow: (windowId: string) => string;
  /** The modifier keys held now, as in `core/modifiers`. React Native Windows leaves them out of pointer events. */
  readonly getModifiers: () => number;
  /** What the key with one of React Native's codes types by itself and with Shift, on the layout in use. Two texts, empty when it types nothing. */
  readonly getKeyCharacters: (code: string) => string;
  /** The app's icon at a size in pixels, as a PNG data URI. Empty when the app has none. */
  readonly getAppIcon: (size: number) => Promise<string>;
  readonly configureTitleBar: (windowId: string, optionsJson: string) => Promise<string>;
  /** Sends an editing command, such as "copy", to the control that has the keyboard. */
  readonly edit: (command: string) => Promise<void>;
  readonly monitorKeyboard: (enabled: boolean) => Promise<void>;
  readonly setKeyRules: (ownerId: string, rulesJson: string, capture: boolean) => Promise<void>;
  /** What has the keyboard in a window, as in `core/keyFocus`. */
  readonly setKeyFocus: (windowId: string, focus: string) => void;
  /** The letters that open a menu with Alt, as capitals. */
  readonly setAccessKeys: (windowId: string, letters: string) => Promise<void>;
  readonly showMenu: (requestJson: string) => Promise<string>;
  readonly addListener: (eventName: string) => void;
  readonly removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.get<Spec>("SparkWindowsShell");
