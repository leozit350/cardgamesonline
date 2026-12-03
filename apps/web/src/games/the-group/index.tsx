import { MAX_PLAYERS, MIN_PLAYERS, clampMission, isPlayerCount, type BotLevelName, type Mode, type PlayerCount } from "@cgo/the-group-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/the-group`. */
export default function TheGroup({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const nn = Number(query.get("n"));
    const n: PlayerCount = isPlayerCount(nn) ? nn : Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, 4)) as PlayerCount;
    const lv = query.get("level");
    const level: BotLevelName = lv === "easy" || lv === "hard" || lv === "inhuman" ? lv : "normal";
    const mode: Mode = query.get("mode") === "free" ? "free" : "campaign";
    const mission = clampMission(Number(query.get("mission")) || 1);
    const target = Number(query.get("target")) || n * 2;
    return <SoloPage key={query.toString()} n={n} level={level} mode={mode} mission={mission} target={target} resume={query.get("resume") === "1"} />;
  }
  return <Home />;
}
