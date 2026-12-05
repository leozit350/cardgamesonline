import { useEffect, useState } from "preact/hooks";

/** Rules side panel: docked next to the table on wide screens, a modal overlay below this width. */
export const DOCK_MIN_WIDTH = 1060;
const KEY = "ins-rules-open";
const listeners = new Set<() => void>();
let open = false;
try { open = localStorage.getItem(KEY) === "1"; } catch { /* storage unavailable */ }
const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(`(min-width: ${DOCK_MIN_WIDTH}px)`) : null;
const emit = () => listeners.forEach((f) => f());
mq?.addEventListener?.("change", emit);

export function setRulesOpen(v: boolean) {
  open = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* ignore */ }
  emit();
}

/** open = the user wants the rules shown; docked = wide enough to show them beside the table. */
export function useRules() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  const docked = !!mq && mq.matches;
  return { open, docked, showDock: open && docked, showModal: open && !docked };
}
