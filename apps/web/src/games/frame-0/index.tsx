import { DEFAULT_PLAYERS, isPlayerCount, type BotLevel } from "@cgo/frame-0-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/frame-0`. */
export default function Frame0({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const n = Number(query.get("n"));
    const lv = query.get("level");
    const level: BotLevel = lv === "easy" || lv === "hard" || lv === "inhuman" ? lv : "normal";
    return <SoloPage key={query.toString()} n={isPlayerCount(n) ? n : DEFAULT_PLAYERS} level={level} />;
  }
  return <Home />;
}
