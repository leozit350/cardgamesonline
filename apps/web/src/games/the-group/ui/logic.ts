import {
  availableTasks, taskById, trueFacts, legalPlays, trickWinner, referenceSeat,
  type Card, type Fact, type PlayerView, type TaskInstance, type TaskSpec, type TrickRecord,
} from "@cgo/the-group-engine";
import { SUIT, cardName } from "./Art";

export const FACT_LABEL: Record<Fact, string> = { highest: "Highest", lowest: "Lowest", only: "Only one" };
export function factSentence(f: Fact, c: Card): string {
  const s = SUIT[c.suit].name.toLowerCase();
  return f === "highest" ? `my highest ${s} card` : f === "lowest" ? `my lowest ${s} card` : `my only ${s} card`;
}

/** Cards of `hand` I may play right now. */
export function legalCards(v: PlayerView, hand: readonly Card[]): Set<number> {
  return new Set(legalPlays(hand, v.trick).map((c) => c.id));
}

export function canCommunicate(v: PlayerView, me: number): boolean {
  if (v.phase !== "play" || v.trick.length > 0) return false;
  if (v.modifiers.some((m) => m.type === "noComm")) return false;
  return !v.seats[me].commUsed;
}
export function commCards(hand: readonly Card[]): Map<number, Fact[]> {
  const m = new Map<number, Fact[]>();
  for (const c of hand) { const f = trueFacts(hand, c); if (f.length) m.set(c.id, f); }
  return m;
}

/** The captain may not take "win no trumps" while others remain (mirrors the engine rule). */
export function captainBarred(v: PlayerView, seat: number, idx: number): boolean {
  if (seat !== v.captain) return false;
  const bar = (t: TaskInstance) => { const s = taskById(t.id).spec; return s.kind === "exactTrumps" && s.n === 0; };
  if (!bar(v.tasks[idx])) return false;
  return v.tasks.some((t, i) => t.owner === null && i !== idx && !bar(t));
}

const wins = (tr: readonly TrickRecord[], s: number) => tr.filter((t) => t.winner === s).length;
const wonCards = (tr: readonly TrickRecord[], s: number) => tr.filter((t) => t.winner === s).flatMap((t) => t.plays.map((p) => p.card));

/** Short live progress text for a pending (or finished) task, from public information only. */
export function progressHint(spec: TaskSpec, owner: number, v: PlayerView, nameOf: (s: number) => string): string | null {
  const tr = v.tricks;
  const w = wins(tr, owner);
  const total = v.totalTricks;
  const cardState = (suit: string, value: number): string => {
    const t = tr.find((x) => x.plays.some((p) => p.card.suit === suit && p.card.value === value));
    if (!t) return "not played yet";
    return t.winner === owner ? "won" : `taken by ${nameOf(t.winner)}`;
  };
  switch (spec.kind) {
    case "winCard": return cardState(spec.card.suit, spec.card.value);
    case "winCards": return spec.cards.map((c) => cardState(c.suit, c.value)).join(" / ");
    case "winCardWith": return cardState(spec.target.suit, spec.target.value);
    case "exactTricks": return `won ${w} of exactly ${spec.n}`;
    case "atLeastTricks": return `won ${w}/${spec.n}`;
    case "atMostTricks": return `won ${w}, max ${spec.n}`;
    case "moreThanCaptain": case "fewerThanCaptain": {
      const ref = referenceSeat(owner, v.captain, v.numPlayers);
      return `${w} vs ${wins(tr, ref)} (${nameOf(ref)})`;
    }
    case "mostTricks": return `${w} won, top rival ${Math.max(0, ...v.seats.filter((s) => s.seat !== owner).map((s) => wins(tr, s.seat)))}`;
    case "firstTrick": return tr.length ? (tr[0].winner === owner ? "won" : "lost") : "trick 1 to come";
    case "lastTrick": case "firstAndLast": return `trick ${Math.min(tr.length + 1, total)} of ${total}`;
    case "trickNumber": return tr.length >= spec.k ? (tr[spec.k - 1].winner === owner ? "won" : "lost") : `trick ${tr.length + 1} of ${total}`;
    case "onlyLastTrick": return `won ${w}`;
    case "consecutive": {
      let best = 0, run = 0;
      for (const t of tr) { run = t.winner === owner ? run + 1 : 0; best = Math.max(best, run); }
      return `best run ${best}/${spec.n}`;
    }
    case "suitCards": return `${wonCards(tr, owner).filter((c) => c.suit === spec.suit).length}/${spec.n} ${spec.suit}`;
    case "allOfValue": return `${wonCards(tr, owner).filter((c) => c.suit !== "trump" && c.value === spec.value).length}/4 sixes`.replace("sixes", `${spec.value}s`);
    case "exactTrumps": return `${wonCards(tr, owner).filter((c) => c.suit === "trump").length} trumps won`;
    case "winWithTrump": return `${tr.filter((t) => t.winner === owner && trickWinner(t.plays).card.suit === "trump").length}/${spec.n} trump wins`;
    case "moreSuitThan": {
      const c = wonCards(tr, owner);
      return `${c.filter((x) => x.suit === spec.a).length} ${spec.a} vs ${c.filter((x) => x.suit === spec.b).length} ${spec.b}`;
    }
    case "noSuit": return `${wonCards(tr, owner).filter((c) => c.suit === spec.suit).length} ${spec.suit} won`;
    case "noValue": return `${wonCards(tr, owner).filter((c) => c.suit !== "trump" && c.value === spec.value).length} such cards won`;
    case "neverInRow": case "noHighWin": case "trickOdd": case "trickBelow": case "trickAbove": case "winWithOne": case "fullSuitsTrick":
      return `won ${w}`;
  }
  return null;
}

export const modifierText = (m: PlayerView["modifiers"][number]): { short: string; long: string } =>
  m.type === "noComm" ? { short: "No communication", long: "Nobody may communicate or call the distress signal." }
  : m.type === "ordered" ? { short: `In order: 1-${m.count}`, long: `Tasks with tokens 1 to ${m.count} must be completed in that order.` }
  : { short: "Captain takes 2", long: "The captain takes two tasks before the draft moves on." };

export const REASON_TEXT: Record<string, string> = {
  allDone: "Every task is done.",
  taskFailed: "A task can no longer be completed.",
  outOfOrder: "A task was finished before the one that had to come first.",
  cardsPlayed: "All tricks were played, but a task was left unfinished.",
};
export { availableTasks, cardName };
