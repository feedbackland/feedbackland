import { useCallback, useEffect, useRef } from "react";

export function useThrottle<T extends unknown[]>(
  callback: (...args: T) => void,
  delay: number,
) {
  const lastRan = useRef(0);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timeout.current !== null) clearTimeout(timeout.current);
    },
    [delay],
  );
  return useCallback(
    (...args: T) => {
      if (timeout.current !== null) clearTimeout(timeout.current);
      const invoke = () => {
        timeout.current = null;
        lastRan.current = Date.now();
        callback(...args);
      };
      const remaining = delay - (Date.now() - lastRan.current);
      if (remaining > 0) timeout.current = setTimeout(invoke, remaining);
      else invoke();
    },
    [callback, delay],
  );
}
