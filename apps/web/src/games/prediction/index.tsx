import { DEFAULT_PLAYERS, isPlayerCount, type BotLevel, type PlayerCount } from "@cgo/prediction-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/prediction`. */
export default function Prediction({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const lv = query.get("level");
    const level: BotLevel = lv === "easy" || lv === "hard" || lv === "inhuman" ? lv : "normal";
    const n = Number(query.get("n"));
    const players: PlayerCount = isPlayerCount(n) ? n : DEFAULT_PLAYERS;
    const ok = (x: string): x is BotLevel => x === "easy" || x === "normal" || x === "hard" || x === "inhuman";
    const parts = (query.get("levels") ?? "").split(",").filter(Boolean);
    const levels = parts.length === players - 1 && parts.every(ok) ? (parts as BotLevel[]) : new Array<BotLevel>(players - 1).fill(level);
    return <SoloPage key={query.toString()} levels={levels} players={players} />;
  }
  return <Home />;
}
