import {
  availableTasks, taskById, trueFacts, legalPlays, trickWinner, referenceSeat, isCaptainBarred,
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
  if ((v.phase !== "play" && v.phase !== "predict") || v.trick.length > 0) return false;
  if (v.modifiers.some((m) => m.type === "noComm")) return false;
  return !v.seats[me].commUsed;
}
export function commCards(hand: readonly Card[]): Map<number, Fact[]> {
  const m = new Map<number, Fact[]>();
  for (const c of hand) { const f = trueFacts(hand, c); if (f.length) m.set(c.id, f); }
  return m;
}

/** Tasks the captain may not take while others remain (mirrors the engine rule). */
export function captainBarred(v: PlayerView, seat: number, idx: number): boolean {
  if (seat !== v.captain) return false;
  if (!isCaptainBarred(taskById(v.tasks[idx].id).spec)) return false;
  return v.tasks.some((t, i) => t.owner === null && i !== idx && !isCaptainBarred(taskById(t.id).spec));
}

const wins = (tr: readonly TrickRecord[], s: number) => tr.filter((t) => t.winner === s).length;
const wonCards = (tr: readonly TrickRecord[], s: number) => tr.filter((t) => t.winner === s).flatMap((t) => t.plays.map((p) => p.card));
const colourOnly = (c: Card) => c.suit !== "trump";

/** Short live progress text for a pending (or finished) task, from public information only. */
export function progressHint(spec: TaskSpec, owner: number, v: PlayerView, nameOf: (s: number) => string, inst?: TaskInstance): string | null {
  const tr = v.tricks;
  const w = wins(tr, owner);
  const total = v.totalTricks;
  const mineCards = wonCards(tr, owner);
  const cardState = (suit: string, value: number): string => {
    const t = tr.find((x) => x.plays.some((p) => p.card.suit === suit && p.card.value === value));
    if (!t) return "not played yet";
    return t.winner === owner ? "won" : `taken by ${nameOf(t.winner)}`;
  };
  const nSuit = (s: string) => mineCards.filter((c) => c.suit === s).length;
  switch (spec.kind) {
    case "winCard": case "winCardLast": return cardState(spec.card.suit, spec.card.value);
    case "winCards": return spec.cards.map((c) => cardState(c.suit, c.value)).join(" / ");
    case "winCardWith": case "winCardWithTrump": return cardState(spec.target.suit, spec.target.value);
    case "winValueWith": case "trickWithValue": return `won ${w} trick${w === 1 ? "" : "s"}`;
    case "exactTricks": return `won ${w} of exactly ${spec.n}`;
    case "atLeastTricks": return `won ${w}/${spec.n}`;
    case "atMostTricks": return `won ${w}, max ${spec.n}`;
    case "predict": {
      if (!inst) return null;
      if (inst.prediction !== null && inst.prediction !== undefined) return `predicted ${inst.prediction}, won ${w}`;
      return inst.predicted ? `secret prediction, won ${w}` : "no prediction yet";
    }
    case "moreThanCaptain": case "fewerThanCaptain": case "sameAsCaptain": {
      const ref = referenceSeat(owner, v.captain, v.numPlayers);
      return `${w} vs ${wins(tr, ref)} (${nameOf(ref)})`;
    }
    case "mostTricks": case "fewestTricks": {
      const others = v.seats.filter((s) => s.seat !== owner).map((s) => wins(tr, s.seat));
      return `${w} won, others ${others.join("/")}`;
    }
    case "moreThanOthers": return `${w} won, others ${tr.length - w}; need ${Math.floor(total / 2) + 1}`;
    case "firstTrick": case "firstTricks": case "onlyFirstTrick": return tr.length ? (tr[0].winner === owner ? "first trick won" : "first trick lost") : "trick 1 to come";
    case "lastTrick": case "firstAndLast": case "onlyLastTrick": return `trick ${Math.min(tr.length + 1, total)} of ${total}`;
    case "trickNumber": return tr.length >= spec.k ? (tr[spec.k - 1].winner === owner ? "won" : "lost") : `trick ${tr.length + 1} of ${total}`;
    case "noneOfFirst": return tr.length >= spec.k ? "safe" : `trick ${tr.length + 1} of the first ${spec.k}`;
    case "consecutive": case "exactRun": {
      let best = 0, run = 0;
      for (const t of tr) { run = t.winner === owner ? run + 1 : 0; best = Math.max(best, run); }
      return `best run ${best}/${spec.n}`;
    }
    case "suitCards": return `${nSuit(spec.suit)}/${spec.n} ${spec.suit}`;
    case "suitExact": return spec.parts.map((p) => `${nSuit(p.suit)}/${p.n} ${p.suit}`).join(", ");
    case "eachSuit": return `${(["pink", "blue", "green", "yellow"] as const).filter((s) => nSuit(s) > 0).length}/4 colours`;
    case "wholeSuit": return (["pink", "blue", "green", "yellow"] as const).map((s) => `${nSuit(s)}`).join("/") + " of 9";
    case "valueCount": return `${mineCards.filter((c) => colourOnly(c) && c.value === spec.value).length} of ${spec.cmp === "exactly" ? "exactly " : ""}${spec.n}`;
    case "allOfValue": return `${mineCards.filter((c) => colourOnly(c) && c.value === spec.value).length}/4 colour ${spec.value}s`;
    case "exactTrumps": return `${mineCards.filter((c) => c.suit === "trump").length} summit cards won`;
    case "onlyTrumps": return `${mineCards.filter((c) => c.suit === "trump").length}/${spec.values.length} summit cards won`;
    case "winWithTrump": return `${tr.filter((t) => t.winner === owner && trickWinner(t.plays).card.suit === "trump").length}/${spec.n} summit wins`;
    case "moreSuitThan": return `${nSuit(spec.a)} ${spec.a} vs ${nSuit(spec.b)} ${spec.b}`;
    case "equalSuits": return `${nSuit(spec.a)} ${spec.a} vs ${nSuit(spec.b)} ${spec.b}`;
    case "noSuit": return `${nSuit(spec.suit)} ${spec.suit} won`;
    case "noSuits": return `${mineCards.filter((c) => (spec.suits as string[]).includes(c.suit)).length} won`;
    case "noValue": return `${mineCards.filter((c) => colourOnly(c) && c.value === spec.value).length} such cards won`;
    case "noValues": return `${mineCards.filter((c) => colourOnly(c) && spec.values.includes(c.value)).length} such cards won`;
    case "neverLead": return `${tr.filter((t) => t.leader === owner).length} led so far`;
    default:
      return `won ${w}`;
  }
}

/** One plain sentence on how a kind of task is judged: shown when a task card is opened. */
export function kindHelp(spec: TaskSpec): string {
  switch (spec.kind) {
    case "winCard": return "You win the trick that holds this card, whoever plays it.";
    case "winCards": return "You must win every listed card; they may come in different tricks.";
    case "winCardWith": return "Win the trick holding the target card while the card you play is the named one.";
    case "winCardWithTrump": return "Win the trick holding the target card, with a summit card as your winner.";
    case "winValueWith": return "Your own colour card of the second number must win a trick that also holds a different colour card of the first number.";
    case "trickWithValue": return "Win a trick in which your winning card is a colour card of that number (summit cards do not count).";
    case "winCardLast": return "Win this card, and it has to be played in the very last trick.";
    case "valueCount": case "allOfValue": return "Counts colour cards of that number among all the cards in tricks you win (summit cards do not count).";
    case "suitCards": case "suitExact": case "eachSuit": case "wholeSuit": case "noSuit": case "noSuits": return "Counts cards of the colours, among all the cards in tricks you win.";
    case "noValue": case "noValues": return "Counts colour cards only: summit cards with the same number do not matter.";
    case "moreSuitThan": return "Counts cards you win. Having none of the smaller colour is fine as long as you win more of the other.";
    case "equalSuits": return "The two counts must match at the end and be at least one each.";
    case "equalSuitsTrick": return "One single trick you win must hold equally many cards of both colours, at least one each.";
    case "exactTrumps": return "Counts summit cards inside the tricks you win. The summit 4 always wins its trick.";
    case "onlyTrumps": return "Win exactly the named summit card among the summit cards: any other one in your tricks fails the task.";
    case "winWithTrump": return "Count the tricks in which a summit card is your winning card.";
    case "exactTricks": case "atLeastTricks": case "atMostTricks": return "Counts the tricks you win, whichever they are.";
    case "predict": return spec.hidden ? "Before the first trick write down how many tricks you will win, in secret. You succeed only with exactly that many." : "Before the first trick announce how many tricks you will win, openly. You succeed only with exactly that many.";
    case "moreThanCaptain": case "fewerThanCaptain": case "sameAsCaptain": return "Compared with the captain's trick count. The captain cannot take this task.";
    case "mostTricks": return "Strictly more tricks than every other player.";
    case "fewestTricks": return "Strictly fewer tricks than every other player.";
    case "moreThanOthers": return "More tricks than all the other players combined: a majority of all tricks.";
    case "onlyFirstTrick": case "onlyLastTrick": return "Win that trick and no other trick.";
    case "firstTricks": case "noneOfFirst": case "firstTrick": case "lastTrick": case "firstAndLast": case "trickNumber": return "Counted by trick number, from the first trick of the mission.";
    case "consecutive": return "Win that many tricks in immediate succession; extra wins elsewhere are fine.";
    case "exactRun": return "A streak of exactly that length: it must end with a trick you do not win (or the end of the mission), and may not be longer.";
    case "neverInRow": return "Never win two tricks one right after the other.";
    case "neverLead": return "You must not open a trick with those colours. You only open a trick after winning one, or as the captain at the start.";
    case "trickOdd": case "trickEven": return "Every card in one trick you win is odd (or even), with no summit card in it.";
    case "trickBelow": case "trickAbove": case "trickRange": return "Add up the card numbers of one trick you win; summit cards may not be in it.";
    case "trickAllAbove": case "trickAllBelow": return "Every card in one trick you win must pass the number test; no summit card may be in it.";
    case "fullSuitsTrick": return "One trick you win holds all four colours and no summit card.";
    case "noHighWin": return "Do not win a trick when your winning card is that high (summit winners do not count).";
  }
}

export const modifierText = (m: PlayerView["modifiers"][number]): { short: string; long: string } =>
  m.type === "noComm" ? { short: "No communication", long: "Nobody may communicate in this mission." }
  : m.type === "ordered" ? { short: `In order: 1-${m.count}`, long: `Tasks with tokens 1 to ${m.count} must be completed in that order.` }
  : { short: "Captain takes 2", long: "The captain takes two tasks before the draft moves on." };

export const REASON_TEXT: Record<string, string> = {
  allDone: "Every task is done.",
  taskFailed: "A task can no longer be completed.",
  outOfOrder: "A task was finished before the one that had to come first.",
  cardsPlayed: "All tricks were played, but a task was left unfinished.",
};
export { availableTasks, cardName };
