import type { BotLevel } from "@cgo/bazaar-run-engine";
import "./style.css";
import { Home } from "./ui/Home";
import { RoomPage } from "./ui/RoomPage";
import { SoloPage } from "./ui/SoloPage";

/** Game entry point loaded lazily by the router. `path` = segments after `#/bazaar-run`. */
export default function BazaarRun({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (path[0] === "room" && path[1]) return <RoomPage key={path[1].toUpperCase()} code={path[1].toUpperCase()} />;
  if (path[0] === "solo") {
    const lv = query.get("level");
    const level: BotLevel = lv === "easy" || lv === "hard" || lv === "inhuman" ? lv : "normal";
    return <SoloPage key={query.toString()} level={level} />;
  }
  return <Home />;
}
