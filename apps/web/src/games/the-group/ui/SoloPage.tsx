import type { BotLevelName, Mode, PlayerCount } from "@cgo/the-group-engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "../../../shared/nav";
import { HOME } from "../routes";
import { Table } from "./Table";

export function SoloPage({ n, levels, mode, mission, target }: { n: PlayerCount; levels: BotLevelName[]; mode: Mode; mission: number; target: number; resume?: boolean }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame({ n, levels, mode, mission, target });
  const g = ref.current;
  useEffect(() => { (window as unknown as { __grp?: unknown }).__grp = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go(HOME)} />;
}
