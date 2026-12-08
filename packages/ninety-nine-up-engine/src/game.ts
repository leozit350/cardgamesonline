import type { Action, ApplyResult, Dir, GameConfig, GameEvent, GameState } from "./types";
import { clone } from "./clone";
import { DECK_COUNTS, HAND_SIZE, LIMIT, MINUS_TEN, NINETY_NINE, PLAY_TWO, REVERSE, START_TOKENS, SWAP_COUNT, isCard, isMode, isNumberCard, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const RECENT = 12;

export function fullDeck(): number[] {
  const d: number[] = [];
  DECK_COUNTS.forEach((n, c) => { for (let i = 0; i < n; i++) d.push(c); });
  return d;
}

const sortHand = (h: number[]) => h.sort((a, b) => a - b);

/** Total after playing `card` on `total` (specials other than −10 leave it unchanged). */
export function totalAfter(total: number, card: number): number {
  if (isNumberCard(card)) return total + card;
  if (card === MINUS_TEN) return total - 10;
  return total;
}

/** Can `card` be played on `total`? The 99 card never can. */
export function canPlay(total: number, card: number): boolean {
  if (card === NINETY_NINE) return false;
  return totalAfter(total, card) <= LIMIT;
}

export const aliveCount = (s: { alive: boolean[] }) => s.alive.filter(Boolean).length;

/** Next living seat from `from` in direction `dir` (never `from` itself unless it is the only one). */
export function nextAlive(s: { alive: boolean[] }, from: number, dir: Dir): number {
  const n = s.alive.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + dir * k) % n) + n) % n;
    if (s.alive[i]) return i;
  }
  return from;
}

/** Sudden death only: a hand of four 99s may be swapped. */
export function canSwap(s: GameState, seat: number): boolean {
  const h = s.hands[seat];
  return s.config.mode === "sudden" && h.length === SWAP_COUNT && h.every((c) => c === NINETY_NINE);
}

function hasPlay(s: GameState, seat: number): boolean {
  return s.hands[seat].some((c) => canPlay(s.total, c));
}

function drawOne(s: GameState, seat: number, events: GameEvent[], rnd: () => number): boolean {
  if (s.deck.length === 0) {
    if (s.discard.length <= 1) return false;
    const top = s.discard.pop()!;
    s.deck = shuffle(s.discard, rnd);
    s.discard = [top];
    events.push({ type: "reshuffle", deckCount: s.deck.length });
  }
  s.hands[seat].push(s.deck.pop()!);
  return true;
}

function refill(s: GameState, seat: number, events: GameEvent[], rnd: () => number) {
  let n = 0;
  while (s.hands[seat].length < HAND_SIZE && drawOne(s, seat, events, rnd)) n++;
  sortHand(s.hands[seat]);
  if (n > 0) events.push({ type: "draw", seat, count: n });
}

function dealRound(s: GameState, first: number, events: GameEvent[]) {
  const rng = makeRng(s.rngState);
  s.deck = shuffle(fullDeck(), rng.next);
  s.discard = [];
  s.hands = s.hands.map(() => []);
  s.total = 0;
  s.dir = 1;
  s.pending = 1;
  s.forced = false;
  s.turn = first;
  s.dealer = nextAlive(s, first, -1);
  s.turnsThisRound = 0;
  s.recent = [];
  s.lastBust = null;
  s.phase = "play";
  // Deal one at a time, starting left of the dealer.
  for (let r = 0; r < HAND_SIZE; r++) {
    let i = first;
    do {
      s.hands[i].push(s.deck.pop()!);
      i = nextAlive(s, i, 1);
    } while (i !== first);
  }
  s.hands.forEach(sortHand);
  s.rngState = rng.state;
  events.push({ type: "start", round: s.round, dealer: s.dealer, first });
  resolveStuck(s, events, rng.next);
  s.rngState = rng.state;
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  const mode = isMode(config.mode) ? config.mode : "tokens";
  const n = config.numPlayers;
  const rng = makeRng(config.seed);
  const dealer = Math.floor(rng.next() * n);
  const s: GameState = {
    config: { numPlayers: n, mode, seed: config.seed },
    phase: "play",
    round: 1,
    dealer,
    turn: 0,
    dir: 1,
    total: 0,
    pending: 1,
    forced: false,
    nextFirst: 0,
    hands: Array.from({ length: n }, () => []),
    deck: [],
    discard: [],
    tokens: Array(n).fill(mode === "tokens" ? START_TOKENS : 0),
    alive: Array(n).fill(true),
    recent: [],
    lastBust: null,
    winner: null,
    turnsThisRound: 0,
    moves: 0,
    rngState: rng.state,
    version: 0,
  };
  const events: GameEvent[] = [];
  dealRound(s, (dealer + 1) % n, events);
  return { state: s, events };
}

/** Tokens mode: deal the next round after a bust. */
export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "not between rounds");
  const s = clone(state);
  s.version++;
  s.round++;
  const events: GameEvent[] = [];
  dealRound(s, s.nextFirst, events);
  return { state: s, events };
}

function bust(s: GameState, seat: number, events: GameEvent[]) {
  const tokensMode = s.config.mode === "tokens";
  let eliminated: boolean;
  if (tokensMode) {
    eliminated = s.tokens[seat] === 0;
    if (!eliminated) s.tokens[seat]--;
  } else eliminated = true;
  if (eliminated) s.alive[seat] = false;
  s.lastBust = { seat, total: s.total, tokens: s.tokens[seat], eliminated };
  events.push({ type: "bust", seat, total: s.total, tokens: s.tokens[seat], eliminated });
  if (aliveCount(s) <= 1) {
    s.phase = "gameOver";
    s.winner = s.alive.indexOf(true);
    events.push({ type: "gameOver", winner: s.winner });
    return;
  }
  if (tokensMode) {
    s.phase = "roundEnd";
    // The player who busted starts the next round (or, if eliminated, the next living player clockwise).
    s.nextFirst = s.alive[seat] ? seat : nextAlive(s, seat, 1);
    events.push({ type: "roundEnd", round: s.round });
    return;
  }
  // Sudden death: their cards go to the bottom of the discard pile; play goes on with the same total.
  s.discard.unshift(...s.hands[seat]);
  s.hands[seat] = [];
  s.turn = nextAlive(s, seat, s.dir);
  s.pending = 1;
  s.forced = false;
}

/** Bust every player to move who cannot play (and may not swap) until someone can move or the round/game ends. */
function resolveStuck(s: GameState, events: GameEvent[], _rnd: () => number) {
  while (s.phase === "play" && !hasPlay(s, s.turn) && !canSwap(s, s.turn)) bust(s, s.turn, events);
}

function validate(s: GameState, seat: number, action: Action): void {
  if (s.phase !== "play") throw new RuleError("bad_phase", s.phase === "gameOver" ? "the game is over" : "the round is over");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "unknown action");
  if (action.type === "swap") {
    if (!canSwap(s, seat)) throw new RuleError("bad_swap", "you can only swap four 99 cards in sudden death");
    return;
  }
  if (action.type !== "play") throw new RuleError("bad_action", "unknown action");
  if (!isCard(action.card) || !s.hands[seat].includes(action.card)) throw new RuleError("bad_card", "that card is not in your hand");
  if (action.card === NINETY_NINE) throw new RuleError("bad_card", "a 99 card can never be played");
  if (!canPlay(s.total, action.card)) throw new RuleError("over_99", "that would take the total over 99");
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  validate(state, seat, action);
  const s = clone(state);
  const rng = makeRng(s.rngState);
  const events: GameEvent[] = [];
  s.version++;
  s.moves++;
  if (action.type === "swap") {
    s.discard.unshift(...s.hands[seat]);
    s.hands[seat] = [];
    events.push({ type: "swap", seat });
    refill(s, seat, events, rng.next);
  } else {
    const card = action.card;
    const h = s.hands[seat];
    h.splice(h.indexOf(card), 1);
    s.discard.push(card);
    const before = s.total;
    s.total = totalAfter(before, card);
    s.recent.push({ seat, card, before, after: s.total });
    if (s.recent.length > RECENT) s.recent.shift();
    const realReverse = card === REVERSE && aliveCount(s) > 2;
    if (realReverse) s.dir = s.dir === 1 ? -1 : 1;
    let nextPending: number;
    if (card === PLAY_TWO) nextPending = 2;
    else if (realReverse) nextPending = s.forced ? 2 : 1;
    else nextPending = 0;
    if (nextPending > 0) {
      s.turn = nextAlive(s, seat, s.dir);
      s.pending = nextPending;
      s.forced = nextPending === 2;
      s.turnsThisRound++;
    } else if (s.pending > 1) {
      s.pending--; // second card of a Play Two
    } else {
      s.turn = nextAlive(s, seat, s.dir);
      s.pending = 1;
      s.forced = false;
      s.turnsThisRound++;
    }
    events.push({ type: "play", seat, card, before, after: s.total, dir: s.dir, next: s.turn, pending: s.pending });
    refill(s, seat, events, rng.next);
  }
  resolveStuck(s, events, rng.next);
  s.rngState = rng.state;
  return { state: s, events };
}

export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase !== "play" || seat !== state.turn) return [];
  const out: Action[] = [];
  for (const c of new Set(state.hands[seat])) if (canPlay(state.total, c)) out.push({ type: "play", card: c });
  if (canSwap(state, seat)) out.push({ type: "swap" });
  return out;
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try { validate(state, seat, action); return true; } catch { return false; }
}
