import { useCallback, useState } from "preact/hooks";
/** Returns a stable function that forces a re-render, and a counter that changes each time. */
export function useRerender(): [() => void, number] {
  const [n, setN] = useState(0);
  const bump = useCallback(() => setN((x) => x + 1), []);
  return [bump, n];
}
