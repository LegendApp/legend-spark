import { iconError, useStableCallback } from "@legendapp/spark-windows-shell";
import type { SparkError } from "@legendapp/spark-desktop-app/src/contracts";
import { useEffect } from "react";

/** Reports a symbol that Windows draws nothing for. */
export function useIconError(symbol: string | undefined, onError: (error: SparkError) => void) {
  const report = useStableCallback(onError);
  useEffect(() => {
    const error = symbol === undefined ? undefined : iconError(symbol);
    if (error) report(error);
  }, [report, symbol]);
}
