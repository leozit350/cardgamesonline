import { useEffect, useState } from "preact/hooks";
import { api } from "../shared/net";
import type { StatsResponse } from "./types";

/** Live per-game stats: fetched on load and every 10 s while the tab is visible. null = unavailable. */
export function useStats(): StatsResponse | null {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  useEffect(() => {
    let dead = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      api<StatsResponse>("/api/stats").then((s) => { if (!dead) setStats(s && typeof s.games === "object" ? s : null); }, () => { if (!dead) setStats(null); });
    };
    load();
    const t = setInterval(load, 10_000);
    document.addEventListener("visibilitychange", load);
    return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, []);
  return stats;
}
