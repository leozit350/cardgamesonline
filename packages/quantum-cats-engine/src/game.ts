import type { Action, ApplyResult, ColourIdx, GameConfig, GameEvent, GameState, PlayerState, RoundSummary, TrickResult } from "./types";
import { clone } from "./clone";
import { CENTRE_REVEAL, TWO_PLAYER_BONUS_MAX, isPlayerCount, rulesFor } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, deckFor, emptyBoard, isValidColour, largestGroup, legalMoves, placeNeutral, trickWinner, whyIllegal } from "./rules";

function freshPlayer(prev: PlayerState | null): PlayerState {
  return {
    hand: [],
    setAside: null,
    prediction: null,
    tricksWon: 0,
    markers: [true, true, true, true],
    score: prev ? prev.score : 0,
    roundScores: prev ? prev.roundScores.slice() : [],
  };
}

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rules = rulesFor(n);
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const deck = shuffle(deckFor(rules.maxNumber), rng.next);
  const players: PlayerState[] = [];
  for (let s = 0; s < n; s++) {
    const p = freshPlayer(prev ? prev.players[s] : null);
    p.hand = deck.splice(0, rules.dealSize).sort((a, b) => a - b);
    players.push(p);
  }
  const centre = deck.splice(0, rules.centre);
  const centreRevealed = centre.slice(0, rules.centre ? CENTRE_REVEAL : 0);
  const centreHidden = centre.slice(centreRevealed.length);
  const board = emptyBoard(rules.maxNumber);
  placeNeutral(board, centreRevealed);
  const startPlayer = prev ? (prev.startPlayer + 1) % n : Math.floor(rng.next() * n);
  const state: GameState = {
    config: { ...config },
    round,
    phase: "discard",
    startPlayer,
    turn: startPlayer,
    board,
    centreRevealed,
    centreHidden,
    players,
    trick: null,
    trickNo: 0,
    lastTrick: null,
    paradox: null,
    lastRound: prev ? prev.lastRound : null,
    winners: null,
    rngState: rng.state,
    version: prev ? prev.version + 1 : 0,
  };
  return { state, events: [{ type: "roundStart", round, startPlayer, handSizes: players.map((p) => p.hand.length), centreRevealed: centreRevealed.slice() }] };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

/** Seats that may act right now (several during the simultaneous set-aside step). */
export function seatsToAct(s: Pick<GameState, "phase" | "players" | "turn">): number[] {
  if (s.phase === "discard") return s.players.map((p, i) => (p.setAside === null ? i : -1)).filter((i) => i >= 0);
  if (s.phase === "predict" || s.phase === "play") return [s.turn];
  return [];
}

// ---- transitions (mutating core, shared with the bots' rollouts) ----

function endRound(s: GameState, paradoxSeat: number | null, events: GameEvent[] | null): void {
  const n = s.config.numPlayers;
  const two = n === 2;
  const tricks = s.players.map((p) => p.tricksWon);
  const groups = s.players.map((_, i) => largestGroup(s.board, i));
  const bonus = s.players.map((p, i) => {
    if (i === paradoxSeat) return 0;
    const made = two ? p.tricksWon <= TWO_PLAYER_BONUS_MAX : p.tricksWon === p.prediction;
    return made ? groups[i] : 0;
  });
  const scores = s.players.map((p, i) => (i === paradoxSeat ? -p.tricksWon : p.tricksWon + bonus[i]));
  s.players.forEach((p, i) => {
    p.score += scores[i];
    p.roundScores.push(scores[i]);
  });
  const totals = s.players.map((p) => p.score);
  const summary: RoundSummary = { round: s.round, tricks, predictions: s.players.map((p) => p.prediction), groups, bonus, paradox: paradoxSeat, scores, totals };
  s.lastRound = summary;
  events?.push({ type: "roundEnd", ...clone(summary) });
  if (s.round + 1 >= n) {
    s.phase = "gameOver";
    const best = Math.max(...totals);
    let winners = totals.map((t, i) => (t === best ? i : -1)).filter((i) => i >= 0);
    if (winners.length > 1) {
      const lastBest = Math.max(...winners.map((i) => scores[i]));
      winners = winners.filter((i) => scores[i] === lastBest);
    }
    s.winners = winners;
    events?.push({ type: "gameOver", totals: totals.slice(), winners: winners.slice() });
  } else s.phase = "roundEnd";
}

/** The player to act has no legal card/colour: paradox, the round ends at once. */
function checkParadox(s: GameState, events: GameEvent[] | null): void {
  if (s.phase !== "play") return;
  const p = s.players[s.turn];
  const leading = !s.trick || s.trick.plays.length === 0;
  if (legalMoves(s.board, p.markers, p.hand, leading).length > 0) return;
  s.paradox = { seat: s.turn, hand: p.hand.slice() };
  events?.push({ type: "paradox", seat: s.turn, hand: p.hand.slice() });
  endRound(s, s.turn, events);
}

function startPlay(s: GameState, events: GameEvent[] | null): void {
  s.phase = "play";
  s.turn = s.startPlayer;
  checkParadox(s, events);
}

/** Apply `action` to `s` in place (validating it). Events are collected when `events` is given. */
export function applyMut(s: GameState, seat: number, action: Action, events: GameEvent[] | null): void {
  const n = s.config.numPlayers;
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= n) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "bad action");
  const p = s.players[seat];
  switch (action.type) {
    case "discard": {
      if (s.phase !== "discard") throw new RuleError("bad_phase", "not the set-aside step");
      if (p.setAside !== null) throw new RuleError("already_done", "you already set a card aside");
      const i = p.hand.indexOf(action.card);
      if (i < 0) throw new RuleError("not_in_hand", "you do not hold that card");
      p.hand.splice(i, 1);
      p.setAside = action.card;
      events?.push({ type: "discard", seat });
      if (s.players.every((x) => x.setAside !== null)) {
        if (rulesFor(n).predictions) {
          s.phase = "predict";
          s.turn = s.startPlayer;
        } else startPlay(s, events);
      }
      return;
    }
    case "predict": {
      if (s.phase !== "predict") throw new RuleError("bad_phase", "not the prediction step");
      if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
      const allowed = rulesFor(n).predictions ?? [];
      if (!allowed.includes(action.n)) throw new RuleError("bad_prediction", `predict one of ${allowed.join(", ")}`);
      p.prediction = action.n;
      events?.push({ type: "predict", seat, n: action.n });
      s.turn = (seat + 1) % n;
      if (s.turn === s.startPlayer) startPlay(s, events);
      return;
    }
    case "play": {
      if (s.phase !== "play") throw new RuleError("bad_phase", "not the trick-taking step");
      if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
      const { card, colour } = action;
      if (!Number.isInteger(card) || !isValidColour(colour)) throw new RuleError("bad_action", "bad card or colour");
      const leading = !s.trick || s.trick.plays.length === 0;
      const why = whyIllegal(s.board, p.markers, p.hand, leading, card, colour);
      if (why) throw new RuleError("illegal", why);
      p.hand.splice(p.hand.indexOf(card), 1);
      let lostMarker: ColourIdx | null = null;
      if (!leading) {
        const led = s.trick!.plays[0].colour;
        if (colour !== led && p.markers[led]) {
          p.markers[led] = false;
          lostMarker = led;
        }
      }
      s.board[colour][card - 1] = seat;
      if (!s.trick || leading) s.trick = { leader: seat, plays: [] };
      s.trick.plays.push({ seat, card, colour });
      events?.push({ type: "play", seat, card, colour, lostMarker });
      if (s.trick.plays.length < n) {
        s.turn = (seat + 1) % n;
        checkParadox(s, events);
        return;
      }
      const w = trickWinner(s.trick.plays);
      const winner = s.trick.plays[w].seat;
      s.players[winner].tricksWon++;
      const result: TrickResult = { plays: s.trick.plays.map((x) => ({ ...x })), winner };
      s.lastTrick = result;
      s.trick = null;
      s.trickNo++;
      events?.push({ type: "trickEnd", ...clone(result), tricksWon: s.players.map((x) => x.tricksWon) });
      if (s.trickNo >= rulesFor(n).tricks) endRound(s, null, events);
      else {
        s.turn = winner;
        checkParadox(s, events);
      }
      return;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  const s: GameState = clone(state);
  const events: GameEvent[] = [];
  applyMut(s, seat, action, events);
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

/** Every legal action for `seat` right now. */
export function legalActions(state: GameState, seat: number): Action[] {
  if (!seatsToAct(state).includes(seat)) return [];
  const p = state.players[seat];
  if (state.phase === "discard") return [...new Set(p.hand)].map((card): Action => ({ type: "discard", card }));
  if (state.phase === "predict") return (rulesFor(state.config.numPlayers).predictions ?? []).map((n): Action => ({ type: "predict", n }));
  const leading = !state.trick || state.trick.plays.length === 0;
  return legalMoves(state.board, p.markers, p.hand, leading).map((m): Action => ({ type: "play", ...m }));
}
