import RawEventEmitter from "@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter";

import { getKeyCharacters } from "../native/shell";

/** `shortcutKey` is set for the keys that type a sign or a digit: what a shortcut calls the key, whatever Shift makes of it. */
interface KeyEvent { code: string; key: string; shiftKey: boolean; shortcutKey?: string }

/**
 * React Native for Windows calls every key with a sign "Unidentified", gives a digit where Shift or a French keyboard types
 * a sign, and has names of its own for the signs of the numeric keypad. This makes `key` what macOS has, before React handles
 * the event: the character the key types on the user's keyboard, with Shift but without the other modifier keys. A key that
 * types nothing by itself, such as an accent or one an input method takes, stays "Unidentified".
 */
export function nameKeys() {
  const name = ({ nativeEvent }: { nativeEvent: KeyEvent }) => {
    const { code, key, shiftKey } = nativeEvent;
    const digit = code.startsWith("Digit");
    if (key !== "Unidentified" && !digit && !/^Numpad[A-Z]/.test(code)) return;
    const [plain, shifted] = getKeyCharacters(code), typed = shiftKey ? shifted : plain;
    if (typed) Object.assign(nativeEvent, { key: typed, shortcutKey: digit ? key : plain });
  };
  RawEventEmitter.addListener("topKeyDown", name);
  RawEventEmitter.addListener("topKeyUp", name);
}
