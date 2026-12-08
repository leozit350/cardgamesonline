import { DEFAULT_PLAYERS, isPlayerCount, type BotLevel } from "@cgo/quantum-cats-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/quantum-cats`. */
export default function QuantumCats({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const lv = query.get("level");
    const level: BotLevel = lv === "easy" || lv === "hard" ? lv : "normal";
    const nq = Number(query.get("n"));
    const n = isPlayerCount(nq) ? nq : DEFAULT_PLAYERS;
    return <SoloPage key={query.toString()} n={n} level={level} />;
  }
  return <Home />;
}
