import type { BotLevel } from "@pnp/engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "./Home";
import { Table } from "./Table";

export function SoloPage({ n, level }: { n: 3 | 4 | 5; level: BotLevel }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame(n, level);
  const g = ref.current;
  useEffect(() => { (window as unknown as { __pnp?: unknown }).__pnp = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go("#/")} />;
}
