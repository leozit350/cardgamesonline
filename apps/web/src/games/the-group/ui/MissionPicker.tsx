import { CAMPAIGN_MISSIONS, maxTarget, type Mode, type PlayerView } from "@cgo/the-group-engine";
import { useState } from "preact/hooks";
import { Seg } from "../../../shared/Seg";
import type { GameController } from "../game/controller";

const MODES: { v: Mode; t: string }[] = [{ v: "campaign", t: "Campaign" }, { v: "free", t: "Free play" }];

/** Compact mission chooser: a campaign mission (up to the furthest reached) or free play at a difficulty. */
export function MissionPicker({ v, ctrl, abandon, onDone }: { v: PlayerView; ctrl: GameController; abandon: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(v.mode);
  const [mission, setMission] = useState(v.mode === "campaign" ? v.mission : 1);
  const [diff, setDiff] = useState(Math.min(v.target, maxTarget(v.numPlayers)));
  const top = Math.max(1, Math.min(CAMPAIGN_MISSIONS, ctrl.maxMission ?? CAMPAIGN_MISSIONS));
  const pick = (m: number) => setMission(Math.min(m, top));
  return (
    <div class="grp-mpick" data-testid="mission-picker">
      <div class="row"><span>Mode</span><Seg<Mode> label="Mission mode" value={mode} onChange={setMode} options={MODES} /></div>
      {mode === "campaign"
        ? <div class="row"><span>Mission</span><select aria-label="Mission" data-testid="pick-mission" value={Math.min(mission, top)} onChange={(e) => pick(Number((e.target as HTMLSelectElement).value))}>{Array.from({ length: top }, (_, i) => <option key={i} value={i + 1}>Mission {i + 1}</option>)}</select></div>
        : <div class="row"><span>Difficulty</span><select aria-label="Difficulty" data-testid="pick-difficulty" value={diff} onChange={(e) => setDiff(Number((e.target as HTMLSelectElement).value))}>{Array.from({ length: maxTarget(v.numPlayers) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></div>}
      {abandon && <p class="muted">This abandons the current mission and deals a new one.</p>}
      <div class="btn-row">
        <button class="btn primary" data-testid="pick-start" onClick={() => { ctrl.startMission?.(mode, Math.min(mission, top), diff); onDone(); }}>{abandon ? "Abandon and start" : "Start"}</button>
        <button class="btn" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
