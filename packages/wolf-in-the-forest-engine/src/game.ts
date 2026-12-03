import type { Action, ApplyResult, Card, GameConfig, GameEvent, GameState, PlayerState, RoundSummary, TrickResult } from "./types";
import { clone } from "./clone";
import { TARGET_SCORE, TRICK_POINTS, dealSizeFor, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, allCards, inHand, isCard, legalPlays, same, sortHand, trickWinner } from "./rules";

const TRICKS_PER_ROUND = 13;

function freshPlayer(prev: PlayerState | null): PlayerState {
  return {
    hand: [],
    tricksWon: 0,
    sevenPoints: 0,
    known: [],
    score: prev ? prev.score : 0,
    roundScores: prev ? prev.roundScores.slice() : [],
  };
}

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const deck = shuffle(allCards(), rng.next);
  const players: PlayerState[] = [];
  for (let s = 0; s < n; s++) {
    const p = freshPlayer(prev ? prev.players[s] : null);
    p.hand = sortHand(deck.splice(deck.length - dealSizeFor(n), dealSizeFor(n)));
    players.push(p);
  }
  const decree = deck.pop() as Card;
  const dealer = prev ? (prev.dealer + 1) % n : Math.floor(rng.next() * n);
  const leader = (dealer + 1) % n;
  const state: GameState = {
    config: { ...config },
    round,
    phase: "play",
    dealer,
    turn: leader,
    decree,
    pile: deck,
    players,
    trick: null,
    pending: null,
    trickNo: 0,
    played: [],
    lastTrick: null,
    lastRound: prev ? prev.lastRound : null,
    winner: null,
    rngState: rng.state,
    version: prev ? prev.version + 1 : 0,
  };
  return {
    state,
    events: [{ type: "roundStart", round, dealer, leader, decree: { ...decree }, pileSize: deck.length, handSizes: players.map((p) => p.hand.length) }],
  };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

export function targetScore(state: Pick<GameState, "config">): number {
  return state.config.targetScore ?? TARGET_SCORE;
}

/** Round points for a trick count. */
export function trickPointsFor(tricks: number): number {
  return TRICK_POINTS[Math.max(0, Math.min(TRICKS_PER_ROUND, tricks))];
}

// ---- state transitions (mutating core, shared with the bots' rollouts) ----

function removeCard(list: Card[], c: Card): void {
  const i = list.findIndex((x) => same(x, c));
  if (i >= 0) list.splice(i, 1);
}

function endRound(s: GameState, events: GameEvent[] | null): void {
  const tricks = s.players.map((p) => p.tricksWon);
  const trickPoints = tricks.map(trickPointsFor);
  const sevenPoints = s.players.map((p) => p.sevenPoints);
  const scores = trickPoints.map((t, i) => t + sevenPoints[i]);
  s.players.forEach((p, i) => {
    p.score += scores[i];
    p.roundScores.push(scores[i]);
  });
  const totals = s.players.map((p) => p.score);
  const summary: RoundSummary = { round: s.round, tricks, trickPoints, sevenPoints, scores, totals };
  s.lastRound = summary;
  s.trick = null;
  events?.push({ type: "roundEnd", ...summary });
  const target = targetScore(s);
  const best = Math.max(...totals);
  const leaders = totals.map((t, i) => (t === best ? i : -1)).filter((i) => i >= 0);
  if (best >= target && leaders.length === 1) {
    s.phase = "gameOver";
    s.winner = leaders[0];
    events?.push({ type: "gameOver", totals: totals.slice(), winner: leaders[0] });
  } else s.phase = "roundEnd"; // a tie at or above the target plays another round
}

function resolveTrick(s: GameState, events: GameEvent[] | null): void {
  const trick = s.trick as NonNullable<GameState["trick"]>;
  const { index, owl } = trickWinner(trick.plays, s.decree.suit);
  const winner = trick.plays[index].seat;
  const loser = trick.plays[1 - index].seat;
  const sevens = trick.plays.filter((p) => p.card.rank === 7).length;
  const loserPlayedMoth = trick.plays.find((p) => p.seat === loser)!.card.rank === 1;
  const nextLeader = loserPlayedMoth ? loser : winner;
  s.players[winner].tricksWon++;
  s.players[winner].sevenPoints += sevens;
  const result: TrickResult = { plays: trick.plays.map((p) => ({ seat: p.seat, card: { ...p.card } })), winner, sevens, owlActive: owl, nextLeader };
  s.lastTrick = result;
  s.trick = null;
  s.trickNo++;
  events?.push({ type: "trickEnd", ...clone(result), tricksWon: s.players.map((p) => p.tricksWon) });
  if (s.trickNo >= TRICKS_PER_ROUND) endRound(s, events);
  else s.turn = nextLeader;
}

/** After a card (and its power, if any) is fully resolved. */
function afterPlay(s: GameState, events: GameEvent[] | null): void {
  const trick = s.trick as NonNullable<GameState["trick"]>;
  if (trick.plays.length < s.config.numPlayers) s.turn = (trick.plays[trick.plays.length - 1].seat + 1) % s.config.numPlayers;
  else resolveTrick(s, events);
}

/** Apply `action` to `s` in place (validating it). Events are collected when `events` is given. */
export function applyMut(s: GameState, seat: number, action: Action, events: GameEvent[] | null): void {
  if (typeof seat !== "number" || !Number.isInteger(seat) || seat < 0 || seat >= s.config.numPlayers) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "bad action");
  if (s.phase !== "play") throw new RuleError("bad_phase", "no actions in this phase");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  const p = s.players[seat];
  if (s.pending) {
    if (s.pending.kind === "swap" && action.type !== "swap") throw new RuleError("pending", "decide the Magpie swap first");
    if (s.pending.kind === "bury" && action.type !== "bury") throw new RuleError("pending", "put a card under the pile first");
  } else if (action.type !== "play") throw new RuleError("bad_action", "play a card");

  switch (action.type) {
    case "play": {
      if (!isCard(action.card)) throw new RuleError("bad_card", "bad card");
      const card = action.card;
      if (!inHand(p.hand, card)) throw new RuleError("not_in_hand", "you do not hold that card");
      const led = s.trick && s.trick.plays.length > 0 ? s.trick.plays[0].card : null;
      if (!legalPlays(p.hand, led).some((c) => same(c, card))) throw new RuleError("must_follow", led && led.rank === 11 && p.hand.some((c) => c.suit === led.suit) ? "against an 11 you must play that suit's 1 or your highest card of it" : "you must follow suit");
      removeCard(p.hand, card);
      removeCard(p.known, card);
      const played = { suit: card.suit, rank: card.rank };
      s.played.push(played);
      if (!s.trick) s.trick = { leader: seat, plays: [] };
      s.trick.plays.push({ seat, card: played });
      events?.push({ type: "play", seat, card: { ...played } });
      if (card.rank === 3) s.pending = { kind: "swap", seat };
      else if (card.rank === 5) {
        const drawn = s.pile.pop() as Card;
        p.hand = sortHand([...p.hand, drawn]);
        events?.push({ type: "draw", seat });
        s.pending = { kind: "bury", seat };
      } else afterPlay(s, events);
      break;
    }
    case "swap": {
      if (action.card === null) {
        events?.push({ type: "swap", seat, put: null, took: null, decree: { ...s.decree } });
      } else {
        if (!isCard(action.card)) throw new RuleError("bad_card", "bad card");
        const card = action.card;
        if (!inHand(p.hand, card)) throw new RuleError("not_in_hand", "you do not hold that card");
        const old = s.decree;
        removeCard(p.hand, card);
        removeCard(p.known, card);
        p.hand = sortHand([...p.hand, old]);
        p.known.push({ ...old });
        s.decree = { suit: card.suit, rank: card.rank };
        events?.push({ type: "swap", seat, put: { ...s.decree }, took: { ...old }, decree: { ...s.decree } });
      }
      s.pending = null;
      afterPlay(s, events);
      break;
    }
    case "bury": {
      if (!isCard(action.card)) throw new RuleError("bad_card", "bad card");
      if (!inHand(p.hand, action.card)) throw new RuleError("not_in_hand", "you do not hold that card");
      removeCard(p.hand, action.card);
      removeCard(p.known, action.card);
      s.pile.unshift({ suit: action.card.suit, rank: action.card.rank });
      events?.push({ type: "bury", seat });
      s.pending = null;
      afterPlay(s, events);
      break;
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

/** Legal actions from the data a viewer can see (shared with the bots). */
export function enumerateActions(hand: readonly Card[], led: Card | null, pending: GameState["pending"], seat: number): Action[] {
  if (pending) {
    if (pending.seat !== seat) return [];
    if (pending.kind === "swap") return [...hand.map((card): Action => ({ type: "swap", card })), { type: "swap", card: null }];
    return hand.map((card): Action => ({ type: "bury", card }));
  }
  return legalPlays(hand, led).map((card): Action => ({ type: "play", card }));
}

/** Every legal action for `seat` right now (empty when it is not their turn). */
export function legalActions(state: GameState, seat: number): Action[] {
  if (state.phase !== "play" || state.turn !== seat) return [];
  const led = state.trick && state.trick.plays.length > 0 ? state.trick.plays[0].card : null;
  return enumerateActions(state.players[seat].hand, led, state.pending, seat);
}
