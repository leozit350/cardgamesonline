import type { BotLevel, PlayerCount } from "@cgo/insurrection-engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "../../../shared/nav";
import { HOME } from "../routes";
import { Table } from "./Table";

export function SoloPage({ levels, players }: { levels: BotLevel[]; players: PlayerCount }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame(levels, players);
  const g = ref.current;
  useEffect(() => { (window as unknown as { __ins?: unknown }).__ins = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go(HOME)} />;
}
