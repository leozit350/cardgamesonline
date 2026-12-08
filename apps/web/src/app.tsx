import { useEffect, useState } from "preact/hooks";
import type { ComponentType } from "preact";
import { findGame } from "./games/registry";
import { Hub } from "./hub/Hub";
import type { GameEntry, GameProps } from "./hub/types";

const SITE = "Card Games Online";

/** Old (pre-hub) links: #/room/CODE and #/solo?... now live under the Pick & Play game. */
function canonical(hash: string): string {
  const m = hash.match(/^#\/(room|solo)(\/[^?]*)?(\?.*)?$/);
  if (m) return `#/pick-and-play/${m[1]}${m[2] ?? ""}${m[3] ?? ""}`;
  // The Wolf in the Woods was briefly published as "wolf-in-the-forest".
  if (hash.startsWith("#/wolf-in-the-forest")) return "#/wolf-in-the-woods" + hash.slice("#/wolf-in-the-forest".length);
  return hash || "#/";
}

function useHash(): string {
  const read = () => {
    const h = location.hash, c = canonical(h);
    if (c !== (h || "#/")) location.replace(c); // replace so Back doesn't bounce into the old link
    return c;
  };
  const [h, setH] = useState(read);
  useEffect(() => {
    const f = () => setH(read());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return h;
}

/** Loads a game's chunk on demand and renders it. */
function GameHost({ game, path, query }: { game: GameEntry } & GameProps) {
  const [Comp, setComp] = useState<ComponentType<GameProps> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dead = false;
    setComp(null); setFailed(false);
    game.load().then((m) => { if (!dead) setComp(() => m.default); }, () => { if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [game]);
  if (Comp) return <Comp path={path} query={query} />;
  return (
    <main class="screen center">
      <p class="muted">{failed ? "Could not load the game. Check your connection and reload." : "Loading…"}</p>
      <a class="btn ghost" href="#/">All games</a>
    </main>
  );
}

export function App() {
  const hash = useHash();
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  const game = findGame(parts[0]);
  useEffect(() => { document.title = game ? `${game.name} — ${SITE}` : `${SITE}: free card games in your browser`; }, [game]);
  if (game) return <GameHost game={game} path={parts.slice(1)} query={new URLSearchParams(query)} />;
  return <Hub />;
}
