import { DEFAULT_PLAYERS, isBotLevel, isMode, isPlayerCount } from "@cgo/ninety-nine-up-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/ninety-nine-up`. */
export default function NinetyNineUp({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const n = Number(query.get("n"));
    const lv = query.get("level");
    const md = query.get("mode");
    return <SoloPage key={query.toString()} n={isPlayerCount(n) ? n : DEFAULT_PLAYERS} level={isBotLevel(lv) ? lv : "normal"} mode={isMode(md) ? md : "tokens"} />;
  }
  return <Home />;
}
