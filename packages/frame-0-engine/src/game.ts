import type { Action, ApplyResult, Card, GameConfig, GameEvent, GameState, PlayerState } from "./types";
import { clone } from "./clone";
import { FRAME_0_SCORE, MAX_ROUND_TURNS, PREFIX_POINTS, RACK_SIZE, TARGET_SCORE, deckSizeFor, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, isFrame0, prefixLength, runBonus } from "./rules";

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const all: Card[] = [];
  for (let v = 1; v <= deckSizeFor(n); v++) all.push(v);
  const deck = shuffle(all, rng.next);
  const players: PlayerState[] = [];
  for (let s = 0; s < n; s++) {
    const frame = deck.splice(deck.length - RACK_SIZE, RACK_SIZE);
    players.push({
      frame,
      roundScores: prev ? prev.players[s].roundScores.slice() : [],
    });
  }
  const top = deck.pop() as Card;
  const startSeat = round % n;
  const state: GameState = {
    config: { ...config },
    round,
    phase: "play",
    startSeat,
    turn: startSeat,
    step: "draw",
    drawn: null,
    deck,
    discard: [top],
    players,
    turnsThisRound: 0,
    rngState: rng.state,
    roundWinner: null,
    version: prev ? prev.version + 1 : 0,
  };
  return { state, events: [{ type: "roundStart", round, startSeat, discardTop: top, deckSize: deck.length }] };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

export function totals(state: GameState): number[] {
  return state.players.map((p) => p.roundScores.reduce((a, b) => a + b, 0));
}

export function targetScore(state: GameState): number {
  return state.config.targetScore ?? TARGET_SCORE;
}

/** True if drawing from the deck is possible (cards left, or a discard pile that can be reshuffled). */
export function canDrawDeck(deckSize: number, discardCount: number): boolean {
  return deckSize > 0 || discardCount > 1;
}

function endRound(s: GameState, winner: number | null, events: GameEvent[]): void {
  const prefixLengths = s.players.map((p) => prefixLength(p.frame));
  const bonus = s.players.map((p, i) => (i === winner ? runBonus(p.frame) : 0));
  const scores = s.players.map((_, i) => (i === winner ? FRAME_0_SCORE + bonus[i] : prefixLengths[i] * PREFIX_POINTS));
  s.players.forEach((p, i) => p.roundScores.push(scores[i]));
  s.roundWinner = winner;
  events.push({
    type: "roundEnd",
    round: s.round,
    winner,
    reason: winner === null ? "stalemate" : "frame0",
    scores,
    prefixLengths,
    bonus,
    frames: s.players.map((p) => p.frame.slice()),
  });
  const t = totals(s);
  if (Math.max(...t) >= targetScore(s)) {
    s.phase = "gameOver";
    const max = Math.max(...t);
    events.push({ type: "gameOver", totals: t, winners: t.flatMap((v, i) => (v === max ? [i] : [])) });
  } else {
    s.phase = "roundEnd";
  }
}

function finishTurn(s: GameState, seat: number, events: GameEvent[]): void {
  s.drawn = null;
  if (isFrame0(s.players[seat].frame)) {
    // Calling is optional: the player decides between calling Frame-0 and playing on.
    s.step = "call";
    return;
  }
  endTurn(s, seat, events);
}

function endTurn(s: GameState, seat: number, events: GameEvent[]): void {
  s.drawn = null;
  s.step = "draw";
  s.turnsThisRound += 1;
  if (s.turnsThisRound >= MAX_ROUND_TURNS) {
    endRound(s, null, events);
  } else {
    s.turn = (seat + 1) % s.config.numPlayers;
  }
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  const s: GameState = clone(state);
  const events: GameEvent[] = [];
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= s.config.numPlayers) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "bad action");
  if (s.phase !== "play") throw new RuleError("bad_phase", "no actions in this phase");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  const p = s.players[seat];

  switch (action.type) {
    case "draw": {
      if (s.step !== "draw") throw new RuleError("already_drawn", "you already drew a card");
      if (action.from === "discard") {
        const card = s.discard.pop() as Card; // the pile always holds at least one card at the start of a turn
        s.drawn = { card, from: "discard" };
        events.push({ type: "draw", seat, from: "discard", card });
      } else if (action.from === "deck") {
        if (s.deck.length === 0) {
          if (s.discard.length <= 1) throw new RuleError("deck_empty", "no cards left to draw from the deck");
          // The discard pile is turned over (not shuffled): the oldest discard is drawn first (deck pops from the end).
          const top = s.discard.pop() as Card;
          s.deck = s.discard.reverse();
          s.discard = [top];
          s.deckFlipped = true;
          events.push({ type: "reshuffle", deckSize: s.deck.length });
        }
        s.drawn = { card: s.deck.pop() as Card, from: "deck" };
        events.push({ type: "draw", seat, from: "deck" });
      } else throw new RuleError("bad_source", "draw from the deck or the discard pile");
      s.step = "place";
      break;
    }
    case "place": {
      if (s.step !== "place" || !s.drawn) throw new RuleError("must_draw", "draw a card first");
      const slot = action.slot;
      if (!Number.isInteger(slot) || slot < 0 || slot >= RACK_SIZE) throw new RuleError("bad_index", "bad slot");
      const fromDiscard = s.drawn.from === "discard";
      const replaced = p.frame[slot];
      p.frame[slot] = s.drawn.card;
      if (!p.shown) p.shown = Array<Card | null>(RACK_SIZE).fill(null);
      p.shown[slot] = fromDiscard ? s.drawn.card : null;
      s.discard.push(replaced);
      events.push({ type: "place", seat, slot, fromDiscard, card: fromDiscard ? s.drawn.card : null, replaced });
      finishTurn(s, seat, events);
      break;
    }
    case "discard": {
      if (s.step !== "place" || !s.drawn) throw new RuleError("must_draw", "draw a card first");
      if (s.drawn.from === "discard") throw new RuleError("must_place", "a card taken from the discard pile must be placed");
      s.discard.push(s.drawn.card);
      events.push({ type: "discardDrawn", seat, card: s.drawn.card });
      finishTurn(s, seat, events);
      break;
    }
    case "call": {
      if (s.step === "place") throw new RuleError("must_place", "place or discard your drawn card first");
      if (!isFrame0(p.frame)) throw new RuleError("not_ascending", "your frame is not in ascending order");
      s.drawn = null;
      s.step = "draw";
      events.push({ type: "frame0", seat });
      endRound(s, seat, events);
      break;
    }
    case "pass": {
      if (s.step !== "call") throw new RuleError("not_calling", "there is nothing to pass on");
      events.push({ type: "pass", seat });
      endTurn(s, seat, events);
      break;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }
  s.version = state.version + 1;
  return { state: s, events };
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    apply(state, seat, action);
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
}

/** Every legal action for `seat` right now (empty when it is not their turn). */
export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase !== "play" || state.turn !== seat) return [];
  if (state.step === "draw") {
    const out: Action[] = [{ type: "draw", from: "discard" }];
    if (canDrawDeck(state.deck.length, state.discard.length)) out.push({ type: "draw", from: "deck" });
    if (isFrame0(state.players[seat].frame)) out.push({ type: "call" });
    return out;
  }
  if (state.step === "call") return [{ type: "call" }, { type: "pass" }];
  const out: Action[] = [];
  for (let slot = 0; slot < RACK_SIZE; slot++) out.push({ type: "place", slot });
  if (state.drawn && state.drawn.from === "deck") out.push({ type: "discard" });
  return out;
}
