import { DEFAULT_PLAYERS, isPlayerCount, type BotLevel } from "@pnp/engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/pick-and-play`. */
export default function PickAndPlay({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const n = Number(query.get("n"));
    const lvq = query.get("level");
    const lv: BotLevel = lvq === "easy" || lvq === "hard" || lvq === "inhuman" ? lvq : "normal";
    return <SoloPage key={query.toString()} n={isPlayerCount(n) ? n : DEFAULT_PLAYERS} level={lv} />;
  }
  return <Home />;
}
