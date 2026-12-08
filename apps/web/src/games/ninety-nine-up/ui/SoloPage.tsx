import type { BotLevel, Mode, PlayerCount } from "@cgo/ninety-nine-up-engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "../../../shared/nav";
import { HOME } from "../routes";
import { Table } from "./Table";

export function SoloPage({ n, level, mode }: { n: PlayerCount; level: BotLevel; mode: Mode }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame(n, level, mode);
  const g = ref.current;
  useEffect(() => { (window as unknown as { __nn?: unknown }).__nn = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go(HOME)} />;
}
