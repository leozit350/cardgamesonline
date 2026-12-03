import type { Action, ActionKind, GameState, PlayerView, SeatView } from "./types";
import { ACTIONS, ACTION_KINDS, FORCED_OVERTHROW_AT } from "./rules";
import { apply } from "./game";

/** What `seat` may see. Own face-down cards only; everything else (counts, revealed cards, coins, history) is public. */
export function viewFor(state: GameState, seat: number | null): PlayerView {
  const p = state.pending;
  const seats: SeatView[] = state.players.map((pl, i) => ({
    seat: i,
    coins: pl.coins,
    cardCount: pl.cards.length,
    revealed: pl.revealed.slice(),
    alive: pl.cards.length > 0,
    hand: seat !== null && i === seat ? pl.cards.slice() : null,
  }));
  const exchangeCards = state.phase === "exchange" && p && seat !== null && seat === p.actor ? [...state.players[seat].cards, ...p.drawn] : null;
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    phase: state.phase,
    turn: state.turn,
    turnNo: state.turnNo,
    seats,
    deckCount: state.deck.length + (state.phase === "exchange" && p ? p.drawn.length : 0),
    pending: p
      ? { actor: p.actor, kind: p.kind, target: p.target, claim: p.claim, cost: p.cost, stage: p.stage, blocker: p.blocker, blockRole: p.blockRole, eligible: p.eligible.slice(), passed: p.passed.slice(), loser: p.loser }
      : null,
    mustOverthrow: state.phase === "action" && state.players[state.turn].coins >= FORCED_OVERTHROW_AT,
    exchangeCards,
    winner: state.winner,
    log: state.log.slice(), // events are immutable once logged
    version: state.version,
  };
}

/** Legal actions for the viewer (never includes `windowTimeout`). Works on the view alone, so bots use it too. */
export function legalFromView(v: PlayerView): Action[] {
  const me = v.viewer;
  if (me === null) return [];
  const out: Action[] = [];
  const p = v.pending;
  const self = v.seats[me];
  if (v.phase === "action" && v.turn === me && self.alive) {
    const targets = v.seats.filter((s) => s.alive && s.seat !== me).map((s) => s.seat);
    if (self.coins >= FORCED_OVERTHROW_AT) {
      for (const t of targets) out.push({ type: "act", kind: "overthrow", target: t });
      return out;
    }
    for (const kind of ACTION_KINDS) {
      const info = ACTIONS[kind];
      if (self.coins < info.cost) continue;
      if (kind === "exchange" && v.deckCount < 2) continue;
      if (info.needsTarget) for (const t of targets) out.push({ type: "act", kind, target: t });
      else out.push({ type: "act", kind });
    }
  } else if (v.phase === "window" && p && p.stage && p.eligible.includes(me) && !p.passed.includes(me)) {
    out.push({ type: "allow" });
    if (p.stage === "challengeAction" || p.stage === "challengeBlock") out.push({ type: "challenge" });
    if (p.stage === "block") for (const role of ACTIONS[p.kind].blockers) out.push({ type: "block", role });
  } else if (v.phase === "lose" && p && p.loser === me) {
    for (let i = 0; i < self.cardCount; i++) out.push({ type: "lose", card: i });
  } else if (v.phase === "exchange" && p && p.actor === me && v.exchangeCards) {
    const m = v.exchangeCards.length;
    const k = self.cardCount;
    const rec = (start: number, acc: number[]) => {
      if (acc.length === k) return void out.push({ type: "keep", keep: acc.slice() });
      for (let i = start; i < m; i++) rec(i + 1, [...acc, i]);
    };
    rec(0, []);
  }
  return out;
}

export function legalActions(state: GameState, seat: number): Action[] {
  return legalFromView(viewFor(state, seat));
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    apply(state, seat, action);
    return true;
  } catch {
    return false;
  }
}

export type { ActionKind };
