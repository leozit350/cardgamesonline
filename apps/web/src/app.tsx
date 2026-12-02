import type { BotLevel } from "@pnp/engine";
import { DEFAULT_PLAYERS, isPlayerCount } from "@pnp/engine";
import { useEffect, useState } from "preact/hooks";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

function useHash(): string {
  const [h, setH] = useState(location.hash || "#/");
  useEffect(() => {
    const f = () => setH(location.hash || "#/");
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return h;
}

export function App() {
  const hash = useHash();
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "room" && parts[1]) return <RoomPage key={parts[1].toUpperCase()} code={parts[1].toUpperCase()} />;
  if (parts[0] === "solo") {
    const q = new URLSearchParams(query);
    const n = Number(q.get("n"));
    const lv = (q.get("level") as BotLevel) || "normal";
    return <SoloPage key={hash} n={isPlayerCount(n) ? n : DEFAULT_PLAYERS} level={lv} />;
  }
  return <Home />;
}
