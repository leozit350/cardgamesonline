import type { Action, ApplyResult, GameConfig, GameEvent, GameState } from "./types";
import { clone } from "./clone";
import { LOSE_AT, NUM_TYPES, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, emptyRow, fullDeck, holderOf, isKind, sortHand } from "./rules";

function deal(config: GameConfig, seed: number, version: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(seed);
  const deck = shuffle(fullDeck(), rng.next);
  // Dealt one by one starting from a random seat, so when 64 does not divide evenly the extra cards go to a random block of seats.
  const dealStart = Math.floor(rng.next() * n);
  const hands: number[][] = Array.from({ length: n }, () => []);
  deck.forEach((c, i) => hands[(dealStart + i) % n].push(c));
  const first = Math.floor(rng.next() * n);
  const state: GameState = {
    config: { ...config },
    phase: "offer",
    turn: first,
    hands: hands.map(sortHand),
    rows: hands.map(() => emptyRow()),
    transit: null,
    history: [],
    loser: null,
    loseReason: null,
    moves: 0,
    rngState: rng.state,
    version,
  };
  return { state, events: [{ type: "start", first, handSizes: state.hands.map((h) => h.length) }] };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return deal(config, config.seed, 0);
}

/** A fresh game at the same table (new deal, new random first player). */
export function rematch(state: GameState): ApplyResult {
  if (state.phase !== "gameOver") throw new RuleError("bad_phase", "the game is not over");
  return deal(state.config, state.rngState ^ 0x9e3779b9, state.version + 1);
}

/** Seats that may still receive the card: not seen it, and not the one holding it now. */
export function passTargets(state: GameState): number[] {
  const t = state.transit;
  if (!t) return [];
  const out: number[] = [];
  for (let i = 0; i < state.config.numPlayers; i++) if (i !== t.receiver && !t.seen.includes(i)) out.push(i);
  return out;
}

/** Throws RuleError when `action` is not legal for `seat`. Never mutates. */
function validate(s: GameState, seat: number, action: Action): void {
  if (s.phase === "gameOver") throw new RuleError("bad_phase", "the game is over");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  const n = s.config.numPlayers;
  const seatOk = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < n;
  switch (action.type) {
    case "offer":
      if (s.phase !== "offer") throw new RuleError("bad_phase", "a card is already on its way");
      if (!isKind(action.card) || !s.hands[seat].includes(action.card)) throw new RuleError("bad_card", "that card is not in your hand");
      if (!seatOk(action.to) || action.to === seat) throw new RuleError("bad_target", "offer it to another player");
      if (!isKind(action.claim)) throw new RuleError("bad_claim", "name a beetle kind");
      return;
    case "call":
      if (s.phase !== "respond" || !s.transit) throw new RuleError("bad_phase", "there is no card to call");
      if (s.transit.peeked) throw new RuleError("must_pass", "you looked at the card, so you must pass it on");
      if (typeof action.verdict !== "boolean") throw new RuleError("bad_action", "say true or false");
      return;
    case "peek":
      if (s.phase !== "respond" || !s.transit) throw new RuleError("bad_phase", "there is no card to peek at");
      if (s.transit.peeked) throw new RuleError("bad_phase", "you already looked");
      if (passTargets(s).length === 0) throw new RuleError("must_call", "everyone else has seen it: you must call");
      return;
    case "pass": {
      if (s.phase !== "respond" || !s.transit) throw new RuleError("bad_phase", "there is no card to pass");
      if (!s.transit.peeked) throw new RuleError("bad_phase", "peek at the card before passing it on");
      if (!seatOk(action.to) || action.to === seat || s.transit.seen.includes(action.to)) throw new RuleError("bad_target", "pass it to a player who has not seen it");
      if (!isKind(action.claim)) throw new RuleError("bad_claim", "name a beetle kind");
      return;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }
}

function endGame(s: GameState, loser: number, reason: "four" | "empty", events: GameEvent[]): void {
  s.phase = "gameOver";
  s.loser = loser;
  s.loseReason = reason;
  s.transit = null;
  events.push({ type: "gameOver", loser, reason });
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  validate(state, seat, action);
  const s = clone(state);
  const events: GameEvent[] = [];
  s.version++;
  s.moves++;
  switch (action.type) {
    case "offer": {
      const i = s.hands[seat].indexOf(action.card);
      s.hands[seat].splice(i, 1);
      s.transit = { card: action.card, receiver: action.to, seen: [seat], peeked: false, chain: [{ from: seat, to: action.to, claim: action.claim }] };
      s.phase = "respond";
      s.turn = action.to;
      events.push({ type: "offer", from: seat, to: action.to, claim: action.claim });
      break;
    }
    case "peek": {
      const t = s.transit!;
      t.seen.push(seat);
      t.peeked = true;
      events.push({ type: "peek", seat });
      break;
    }
    case "pass": {
      const t = s.transit!;
      t.chain.push({ from: seat, to: action.to, claim: action.claim });
      t.receiver = action.to;
      t.peeked = false;
      s.turn = action.to;
      events.push({ type: "pass", from: seat, to: action.to, claim: action.claim });
      break;
    }
    case "call": {
      const t = s.transit!;
      const passer = holderOf(t.chain);
      const claim = t.chain[t.chain.length - 1].claim;
      const claimTrue = t.card === claim;
      const correct = action.verdict === claimTrue;
      const taker = correct ? passer : seat;
      s.rows[taker][t.card]++;
      s.history.push({ card: t.card, chain: t.chain.map((c) => ({ ...c })), caller: seat, verdict: action.verdict, correct, taker });
      events.push({ type: "reveal", card: t.card, claim, passer, caller: seat, verdict: action.verdict, correct, taker });
      s.transit = null;
      s.phase = "offer";
      s.turn = taker;
      if (s.rows[taker][t.card] >= LOSE_AT) endGame(s, taker, "four", events);
      else if (s.hands[taker].length === 0) endGame(s, taker, "empty", events);
      break;
    }
  }
  return { state: s, events };
}

/** Every legal action for `seat` (empty when it is not their turn). */
export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase === "gameOver" || seat !== state.turn) return [];
  const n = state.config.numPlayers;
  const out: Action[] = [];
  if (state.phase === "offer") {
    for (const card of new Set(state.hands[seat])) {
      for (let to = 0; to < n; to++) {
        if (to === seat) continue;
        for (let claim = 0; claim < NUM_TYPES; claim++) out.push({ type: "offer", card, to, claim });
      }
    }
    return out;
  }
  const t = state.transit!;
  const targets = passTargets(state);
  if (t.peeked) {
    for (const to of targets) for (let claim = 0; claim < NUM_TYPES; claim++) out.push({ type: "pass", to, claim });
    return out;
  }
  out.push({ type: "call", verdict: true }, { type: "call", verdict: false });
  if (targets.length > 0) out.push({ type: "peek" });
  return out;
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    validate(state, seat, action);
    return true;
  } catch {
    return false;
  }
}
