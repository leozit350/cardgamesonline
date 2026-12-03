import { taskById, type GameEvent, type PlayerView } from "@cgo/the-group-engine";
import { useEffect, useState } from "preact/hooks";
import type { GameController } from "../game/controller";
import { Mark, TaskCard } from "./Art";
import { MissionPicker } from "./MissionPicker";
import { REASON_TEXT, progressHint } from "./logic";

type NameOf = (seat: number, you?: boolean) => string;
type End = Extract<GameEvent, { type: "missionEnd" }>;

export function MissionEnd({ v, ctrl, ev, nameOf, onLeave }: { v: PlayerView; ctrl: GameController; ev: End | null; nameOf: NameOf; onLeave: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [voted, setVoted] = useState(false);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const r = v.result ?? ev;
  if (!r) return null;
  const ok = r.success;
  const left = ctrl.nextAt ? Math.max(0, Math.ceil((ctrl.nextAt - now) / 1000)) : null;
  const failed = r.failedTask !== null ? v.tasks[r.failedTask] : null;
  const hint = failed && failed.owner !== null ? progressHint(taskById(failed.id).spec, failed.owner, v, (s) => nameOf(s, false), failed) : null;
  const done = ev?.campaignComplete ?? v.campaignComplete;
  const label = ok ? (done ? "Play on" : "Next mission") : "Try again";
  return (
    <div class={`grp-overlay ${ok ? "win" : "lose"}`} role="dialog" aria-modal="true" aria-label="Mission result" data-testid="mission-end">
      {ok && <div class="grp-confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ "--x": `${(i * 37) % 100}%`, "--d": `${(i % 7) * 0.12}s`, "--h": `${(i * 53) % 360}` }} />)}</div>}
      <div class="grp-panel">
        <h2>{ok ? (done ? "Campaign complete!" : `Mission ${v.mission} complete!`) : `Mission ${v.mission} failed`}</h2>
        {ok ? <p class="muted">Every task is done. The whole group made it.{v.mode === "campaign" && r.attempts ? ` Logbook: ${r.attempts} attempt${r.attempts === 1 ? "" : "s"}${v.signalActive ? " (the distress signal adds one)" : ""}.` : ""}</p> : (
          <>
            <p class="muted">{REASON_TEXT[r.reason]}</p>
            {failed && failed.owner !== null && (
              <div class="grp-failed">
                <TaskCard id={failed.id} n={v.numPlayers} order={failed.order} status="failed" class="big" />
                <p><b>{nameOf(failed.owner)}</b> {failed.owner === v.viewer ? "were" : "was"} asked: {taskById(failed.id).text}{hint ? ` (${hint})` : ""}.</p>
              </div>
            )}
          </>
        )}
        <ul class="grp-endtasks">
          {v.tasks.map((t, i) => (
            <li key={i} class={`st-${t.status}`}><span class="grp-etm">{t.status === "pending" ? "-" : <Mark status={t.status} />}</span><span>{taskById(t.id).text}{t.prediction !== null && t.prediction !== undefined ? ` (predicted ${t.prediction})` : ""}</span><em>{t.owner !== null ? nameOf(t.owner, false) : ""}</em></li>
          ))}
        </ul>
        {!ok && <p class="muted">Try the same tasks again, or draw new ones. The cards are dealt again either way{v.signalActive ? "; the distress signal stays active" : ""}.</p>}
        <div class="btn-row">
          {v.viewer !== null && <button class="btn primary" disabled={voted} data-testid="next-mission" onClick={() => { setVoted(true); ctrl.nextMission(false); }}>{voted && ctrl.kind === "online" ? "Waiting…" : `${ok ? label : "Same tasks"}${left !== null ? ` (${left})` : ""}`}</button>}
          {v.viewer !== null && !ok && <button class="btn" disabled={voted} data-testid="next-new-tasks" onClick={() => { setVoted(true); ctrl.nextMission(true); }}>New tasks</button>}
          {ctrl.startMission && <button class="btn" data-testid="choose-mission" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Choose mission…</button>}
          <button class="btn" onClick={onLeave}>Home</button>
        </div>
        {choosing && ctrl.startMission && <MissionPicker v={v} ctrl={ctrl} abandon={false} onDone={() => setChoosing(false)} />}
        {v.viewer === null && <p class="muted">The next mission starts automatically.</p>}
      </div>
    </div>
  );
}
