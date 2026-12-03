import { DEFAULT_PLAYERS, isPlayerCount, type BotLevel, type PlayerCount } from "@cgo/insurrection-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/insurrection`. */
export default function Insurrection({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const lv = query.get("level");
    const level: BotLevel = lv === "easy" || lv === "hard" || lv === "inhuman" ? lv : "normal";
    const n = Number(query.get("n"));
    const players: PlayerCount = isPlayerCount(n) ? n : DEFAULT_PLAYERS;
    return <SoloPage key={query.toString()} level={level} players={players} />;
  }
  return <Home />;
}
