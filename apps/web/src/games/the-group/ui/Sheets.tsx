import { difficultyOf, taskById, trickWinner, type Card as CardT, type PlayerView, type TaskStatus } from "@cgo/the-group-engine";
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Card, SUIT, SuitIcon, TaskCard, cardName } from "./Art";
import { HowTo } from "./HowTo";
import { kindHelp, modifierText, progressHint } from "./logic";

type NameOf = (seat: number, you?: boolean) => string;

function Sheet({ title, onClose, children, testid }: { title: string; onClose: () => void; children: ComponentChildren; testid: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div class="grp-sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid={testid}>
      <div class="grp-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div class="grp-sheet-head"><h3>{title}</h3><button type="button" class="btn small" onClick={onClose} aria-label="Close" data-testid="sheet-close">Close</button></div>
        <div class="grp-sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** One finished trick: the cards in play order, the leader and the winner marked. */
function TrickRow({ v, t, nameOf }: { v: PlayerView; t: PlayerView["tricks"][number]; nameOf: NameOf }) {
  const win = trickWinner(t.plays).seat;
  return (
    <div class="grp-trow" data-testid={`trick-${t.index}`}>
      <b class="grp-trow-n">Trick {t.index + 1}</b>
      <div class="grp-trow-cards">
        {t.plays.map((p) => (
          <div key={p.seat} class={`grp-trow-c ${p.seat === win ? "won" : ""}`}>
            <Card c={p.card} />
            <span class="grp-trow-who">{nameOf(p.seat, false)}{p.seat === t.leader ? " (led)" : ""}</span>
          </div>
        ))}
      </div>
      <span class="grp-trow-win">Won by <b>{nameOf(win)}</b></span>
      <span class="sr-only">{v.numPlayers} cards</span>
    </div>
  );
}

export function TrickSheet({ v, nameOf, onClose }: { v: PlayerView; nameOf: NameOf; onClose: () => void }) {
  const [tab, setTab] = useState<"last" | "all">("last");
  const last = v.tricks[v.tricks.length - 1];
  return (
    <Sheet title="Tricks" onClose={onClose} testid="trick-sheet">
      <div class="seg" role="tablist">
        <button role="tab" aria-selected={tab === "last"} class={tab === "last" ? "on" : ""} onClick={() => setTab("last")}>Last trick</button>
        <button role="tab" aria-selected={tab === "all"} class={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>All tricks</button>
      </div>
      {v.trick.length > 0 && (
        <div class="grp-trow now" data-testid="trick-now">
          <b class="grp-trow-n">Now in play</b>
          <div class="grp-trow-cards">{v.trick.map((p) => <div key={p.seat} class="grp-trow-c"><Card c={p.card} /><span class="grp-trow-who">{nameOf(p.seat, false)}</span></div>)}</div>
        </div>
      )}
      {tab === "last" ? (last ? <TrickRow v={v} t={last} nameOf={nameOf} /> : <p class="muted">No trick has been won yet.</p>)
        : v.tricks.length ? v.tricks.slice().reverse().map((t) => <TrickRow key={t.index} v={v} t={t} nameOf={nameOf} />) : <p class="muted">No trick has been won yet.</p>}
    </Sheet>
  );
}

/** Which cards are still out: played ones greyed out, cards in my hand and publicly told cards marked. */
export function CardTracker({ v, onClose }: { v: PlayerView; onClose: () => void }) {
  const played = new Map<number, number>(); // card id -> trick number
  v.tricks.forEach((t) => t.plays.forEach((p) => played.set(p.card.id, t.index + 1)));
  v.trick.forEach((p) => played.set(p.card.id, v.tricks.length + 1));
  const mine = new Set<number>((v.viewer !== null ? v.seats[v.viewer].hand ?? [] : []).map((c) => c.id));
  const told = new Map<number, number>(v.comms.filter((c) => !c.played).map((c) => [c.card.id, c.seat]));
  const rows: { suit: string; max: number; base: number }[] = [
    { suit: "pink", max: 9, base: 0 }, { suit: "blue", max: 9, base: 9 }, { suit: "green", max: 9, base: 18 }, { suit: "yellow", max: 9, base: 27 }, { suit: "trump", max: 4, base: 36 },
  ];
  let out = 0, total = 0;
  for (const r of rows) for (let k = 0; k < r.max; k++) { total++; if (played.has(r.base + k)) out++; }
  const unseen = total - out - mine.size;
  return (
    <Sheet title="Cards played" onClose={onClose} testid="card-tracker">
      <p class="muted">{out} of {total} cards are out. {unseen} are still unseen in other hands{v.numPlayers === 3 ? " (one card stays unplayed in a 3-player game)" : ""}.</p>
      <div class="grp-trk" role="table" aria-label="Cards by colour and number">
        {rows.map((r) => (
          <div key={r.suit} class="grp-trk-row" role="row">
            <span class="grp-trk-suit" role="rowheader"><SuitIcon suit={r.suit} /> {SUIT[r.suit].name}</span>
            {Array.from({ length: r.max }, (_, k) => {
              const id = r.base + k;
              const c: CardT = { id, suit: r.suit as CardT["suit"], value: k + 1 };
              const state = played.has(id) ? "out" : mine.has(id) ? "mine" : told.has(id) ? "told" : "";
              return (
                <span key={id} role="cell" class={`grp-trk-c s-${r.suit} ${state}`} data-testid={`trk-${id}`} title={`${cardName(c)}: ${state === "out" ? `played in trick ${played.get(id)}` : state === "mine" ? "in your hand" : state === "told" ? `known: in ${told.get(id)! + 1}'s hand` : "not seen"}`} aria-label={`${cardName(c)}: ${state || "unseen"}`}>
                  {k + 1}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p class="grp-fine">Grey: already played. Outlined: in your hand. Dotted: told to the group and still in someone's hand.</p>
    </Sheet>
  );
}

export function TaskSheet({ v, seat, index, nameOf, state, onClose }: { v: PlayerView; seat: number; index: number; nameOf: NameOf; state: TaskStatus; onClose: () => void }) {
  const t = v.tasks[index];
  const def = taskById(t.id);
  const hint = progressHint(def.spec, seat, v, (s) => nameOf(s, false), t);
  return (
    <Sheet title="Task" onClose={onClose} testid="task-sheet">
      <div class="grp-tsheet">
        <TaskCard id={t.id} n={v.numPlayers} order={t.order} status={state} class="big" />
        <div>
          <p class="grp-tsheet-text" data-testid="task-sheet-text">{def.text}</p>
          <p class="muted">Held by <b>{nameOf(seat)}</b> · difficulty {difficultyOf(def, v.numPlayers)} · {state === "pending" ? "still open" : state}{t.order !== undefined ? ` · order token ${t.order}` : ""}</p>
          {hint && <p><b>Progress:</b> {hint}</p>}
          <p>{kindHelp(def.spec)}</p>
        </div>
      </div>
    </Sheet>
  );
}

export function HelpSheet({ v, onClose }: { v: PlayerView; onClose: () => void }) {
  const kinds = new Map<string, string>();
  for (const t of v.tasks) { const d = taskById(t.id); if (!kinds.has(d.spec.kind)) kinds.set(d.spec.kind, `${d.text}: ${kindHelp(d.spec)}`); }
  return (
    <Sheet title="Help" onClose={onClose} testid="help-sheet">
      {v.tasks.length > 0 && (
        <section class="grp-help-now">
          <h4>This mission</h4>
          <ul>{[...kinds.values()].map((x) => <li key={x}>{x}</li>)}</ul>
          {v.modifiers.map((m, i) => <p key={i}><b>{modifierText(m).short}.</b> {modifierText(m).long}</p>)}
          {v.numPlayers === 3 && <p><b>Three players:</b> the deck has 40 cards, so one player gets 14 cards. Only 13 tricks are played: that player simply keeps one card unplayed at the end (their choice).</p>}
        </section>
      )}
      <HowTo />
    </Sheet>
  );
}
