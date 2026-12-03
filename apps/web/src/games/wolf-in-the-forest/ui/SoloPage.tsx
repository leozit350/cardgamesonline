import type { BotLevel } from "@cgo/wolf-in-the-forest-engine";
import { useEffect, useRef } from "preact/hooks";
import { SoloGame } from "../game/solo";
import { go } from "../../../shared/nav";
import { HOME } from "../routes";
import { Table } from "./Table";

export function SoloPage({ level }: { level: BotLevel }) {
  const ref = useRef<SoloGame | null>(null);
  if (!ref.current) ref.current = new SoloGame(level);
  const g = ref.current;
  useEffect(() => { (window as unknown as { __wf?: unknown }).__wf = g; return () => g.dispose(); }, [g]);
  return <Table ctrl={g} onLeave={() => go(HOME)} />;
}
