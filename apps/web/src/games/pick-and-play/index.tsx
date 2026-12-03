import { DEFAULT_PLAYERS, isPlayerCount } from "@pnp/engine";
import "./style.css";
import { parseSeatLevels } from "../../shared/SeatLevels";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/pick-and-play`. */
export default function PickAndPlay({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const n = Number(query.get("n"));
    const np = isPlayerCount(n) ? n : DEFAULT_PLAYERS;
    return <SoloPage key={query.toString()} n={np} levels={parseSeatLevels(query, np - 1)} />;
  }
  return <Home />;
}
