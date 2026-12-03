import type { BotLevel, PlayerCount } from "@cgo/frame-0-engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "../../../shared/nav";
import { HOME } from "../routes";
import { Table } from "./Table";

export function SoloPage({ n, levels }: { n: PlayerCount; levels: BotLevel[] }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame(n, levels);
  const g = ref.current;
  useEffect(() => { (window as unknown as { __f0?: unknown }).__f0 = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go(HOME)} />;
}
