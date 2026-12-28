import { useCallback, useLayoutEffect, useRef } from "react";

export function useRefValue<Value>(value: Value) {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; }, [value]);
  return ref;
}
/** Always calls the latest `callback`, but stays the same function. */
export function useStableCallback<Arguments extends unknown[], Result>(callback: (...args: Arguments) => Result): (...args: Arguments) => Result {
  const ref = useRefValue(callback);
  return useCallback((...args: Arguments) => ref.current(...args), [ref]);
}
