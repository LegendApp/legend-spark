import { useEffect, useState } from "react";
import type { BlurEvent, FocusEvent } from "react-native";

import { type KeyFocus, releaseKeys, takeKeys } from "./core/keyFocus";
import { useShellWindowId } from "./theme";

interface Handlers { onBlur?: ((event: BlurEvent) => void) | null; onFocus?: ((event: FocusEvent) => void) | null }
/** For what surrounds controls that the arrow keys go through. It comes before the controls themselves. */
export function useChoiceKeys() {
  const { onBlur, onFocus } = useKeyFocus("choices", {});
  return { onBlur, onFocusCapture: onFocus };
}
/** The handlers that keep `kind`'s keys with a control while it has the keyboard, around the control's own. */
export function useKeyFocus(kind: KeyFocus, { onBlur, onFocus }: Handlers) {
  const windowId = useShellWindowId();
  const [owner] = useState(() => ({}));
  useEffect(() => () => releaseKeys(windowId, owner), [owner, windowId]);
  return {
    onBlur: (event: BlurEvent) => { releaseKeys(windowId, owner); onBlur?.(event); },
    onFocus: (event: FocusEvent) => { takeKeys(windowId, owner, kind, event); onFocus?.(event); },
  };
}
