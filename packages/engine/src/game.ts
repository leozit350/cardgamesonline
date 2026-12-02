import type { Action, ApplyResult, GameConfig, GameEvent, GameState, HeldCard, PlayerState } from "./types";
import { clone } from "./clone";
import { deckFor } from "./deck";
import { PLAYER_COUNT_RULES, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import {
  RuleError,
  beats,
  canScoutFrom,
  classifyShow,
  enumeratePlayActions,
  handAfterScout,
  showAfterScout,
} from "./rules";

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const cards = shuffle(deckFor(n), rng.next);
  const per = cards.length / n;
  const players: PlayerState[] = [];
  for (let s = 0; s < n; s++) {
    const hand: HeldCard[] = cards
      .slice(s * per, (s + 1) * per)
      .map((card) => ({ card, flipped: rng.next() < 0.5 }));
    players.push({
      hand,
      handPublic: hand.map(() => false),
      captured: 0,
      scoutTokens: 0,
      scoutShowAvailable: true,
      flipDecided: false,
      roundScores: prev ? prev.players[s].roundScores.slice() : [],
    });
  }
  const startSeat = round % n;
  const state: GameState = {
    config: { ...config },
    round,
    totalRounds: PLAYER_COUNT_RULES[n].rounds,
    phase: "flip",
    startSeat,
    turn: startSeat,
    active: null,
    players,
    rngState: rng.state,
    roundEnder: null,
    version: prev ? prev.version + 1 : 0,
  };
  return {
    state,
    events: [{ type: "roundStart", round, startSeat, handSizes: players.map((p) => p.hand.length) }],
  };
}

export function createGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function startNextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

export function totals(state: GameState): number[] {
  return state.players.map((p) => p.roundScores.reduce((a, b) => a + b, 0));
}

function endRound(s: GameState, ender: number, reason: "emptyHand" | "unbeaten", events: GameEvent[]): void {
  const breakdown = s.players.map((p, i) => ({
    captured: p.captured,
    tokens: p.scoutTokens,
    handPenalty: i === ender ? 0 : p.hand.length,
  }));
  const scores = breakdown.map((b) => b.captured + b.tokens - b.handPenalty);
  s.players.forEach((p, i) => p.roundScores.push(scores[i]));
  s.roundEnder = ender;
  events.push({ type: "roundEnd", round: s.round, ender, reason, scores, breakdown });
  if (s.round + 1 >= s.totalRounds) {
    s.phase = "gameOver";
    const t = totals(s);
    const max = Math.max(...t);
    events.push({ type: "gameOver", totals: t, winners: t.flatMap((v, i) => (v === max ? [i] : [])) });
  } else {
    s.phase = "roundEnd";
  }
}

function checkInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n);
}

/** Perform a scout on the (cloned) state. */
function doScout(
  s: GameState,
  seat: number,
  fromEnd: "left" | "right",
  flip: boolean,
  insertAt: number,
  usedScoutShow: boolean,
  events: GameEvent[],
): void {
  const active = s.active;
  if (!active || !canScoutFrom(active, seat)) throw new RuleError("cannot_scout", "nothing to scout");
  if (fromEnd !== "left" && fromEnd !== "right") throw new RuleError("bad_index", "bad end");
  const p = s.players[seat];
  if (!checkInt(insertAt) || insertAt < 0 || insertAt > p.hand.length) throw new RuleError("bad_index", "bad insertAt");
  const taken = fromEnd === "left" ? active.cards[0] : active.cards[active.cards.length - 1];
  const newCard: HeldCard = { card: taken.card, flipped: taken.flipped !== !!flip };
  p.hand = handAfterScout(p.hand, active, fromEnd, !!flip, insertAt);
  p.handPublic.splice(insertAt, 0, true);
  active.cards = showAfterScout(active, fromEnd);
  if (active.cards.length > 0) active.kind = classifyShow(active.cards) ?? active.kind;
  s.players[active.owner].scoutTokens += 1;
  events.push({
    type: "scout",
    seat,
    fromOwner: active.owner,
    fromEnd,
    card: newCard.card,
    flipped: newCard.flipped,
    insertAt,
    usedScoutShow,
  });
}

/** Perform a show on the (cloned) state; returns true if the round ended. */
function doShow(s: GameState, seat: number, start: number, end: number, events: GameEvent[]): void {
  const p = s.players[seat];
  if (!checkInt(start) || !checkInt(end) || start < 0 || end < start || end >= p.hand.length)
    throw new RuleError("bad_index", "bad show range");
  const cards = p.hand.slice(start, end + 1);
  const kind = classifyShow(cards);
  if (!kind) throw new RuleError("invalid_show", "not a set or run");
  const cur = s.active && s.active.cards.length > 0 ? s.active.cards : null;
  if (!beats(cards, cur)) throw new RuleError("does_not_beat", "show does not beat the active show");
  const captured = cur ? cur.length : 0;
  const previousOwner = s.active ? s.active.owner : null;
  p.captured += captured;
  p.hand.splice(start, end - start + 1);
  p.handPublic.splice(start, end - start + 1);
  s.active = { owner: seat, cards: cards.map((c) => ({ ...c, card: { ...c.card } })), kind };
  events.push({ type: "show", seat, start, end, cards, kind, captured, previousOwner });
}

function advanceTurn(s: GameState, seat: number, events: GameEvent[]): void {
  const next = (seat + 1) % s.config.numPlayers;
  if (s.active && next === s.active.owner) {
    endRound(s, s.active.owner, "unbeaten", events);
  } else {
    s.turn = next;
  }
}

export function applyAction(state: GameState, seat: number, action: Action): ApplyResult {
  const s: GameState = clone(state);
  const events: GameEvent[] = [];
  if (!checkInt(seat) || seat < 0 || seat >= s.config.numPlayers) throw new RuleError("bad_seat", "bad seat");
  if (!action || typeof action !== "object") throw new RuleError("bad_action", "bad action");
  const p = s.players[seat];

  if (s.phase === "flip") {
    if (action.type !== "flipHand") throw new RuleError("bad_phase", "must decide on flipping the hand");
    if (p.flipDecided) throw new RuleError("already_decided", "already decided");
    if (action.flip) {
      p.hand = p.hand.reverse().map((h) => ({ card: h.card, flipped: !h.flipped }));
      p.handPublic.reverse();
    }
    p.flipDecided = true;
    events.push({ type: "handFlipped", seat, flipped: !!action.flip });
    if (s.players.every((q) => q.flipDecided)) {
      s.phase = "play";
      s.turn = s.startSeat;
    }
  } else if (s.phase === "play") {
    if (action.type === "flipHand") throw new RuleError("bad_phase", "flip phase is over");
    if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
    switch (action.type) {
      case "show": {
        doShow(s, seat, action.start, action.end, events);
        if (p.hand.length === 0) endRound(s, seat, "emptyHand", events);
        else advanceTurn(s, seat, events);
        break;
      }
      case "scout": {
        doScout(s, seat, action.fromEnd, action.flip, action.insertAt, false, events);
        advanceTurn(s, seat, events);
        break;
      }
      case "scoutShow": {
        if (!p.scoutShowAvailable) throw new RuleError("scout_show_used", "Scout & Show already used this round");
        doScout(s, seat, action.fromEnd, action.flip, action.insertAt, true, events);
        doShow(s, seat, action.start, action.end, events);
        p.scoutShowAvailable = false;
        if (p.hand.length === 0) endRound(s, seat, "emptyHand", events);
        else advanceTurn(s, seat, events);
        break;
      }
      default:
        throw new RuleError("bad_action", "unknown action");
    }
  } else {
    throw new RuleError("bad_phase", "no actions in this phase");
  }
  s.version = state.version + 1;
  return { state: s, events };
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    applyAction(state, seat, action);
    return true;
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
}

export function legalActions(state: GameState, seat: number): Action[] {
  if (seat < 0 || seat >= state.config.numPlayers) return [];
  const p = state.players[seat];
  if (state.phase === "flip") {
    return p.flipDecided
      ? []
      : [
          { type: "flipHand", flip: false },
          { type: "flipHand", flip: true },
        ];
  }
  if (state.phase !== "play" || state.turn !== seat) return [];
  return enumeratePlayActions(p.hand, state.active, seat, p.scoutShowAvailable);
}
