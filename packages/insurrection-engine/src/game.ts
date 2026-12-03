import type { Action, ApplyResult, GameConfig, GameEvent, GameState, Pending, Resume, Role, WindowStage } from "./types";
import { clone } from "./clone";
import { PLAYER_COUNT_RULES, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { ACTIONS, FORCED_OVERTHROW_AT, RuleError, fullDeck } from "./rules";

const LOG_CAP = 160;

/** Copy of a state that apply() may mutate. Log events are never mutated after creation, so they are shared. */
function cloneState(st: GameState): GameState {
  return {
    ...st,
    config: { ...st.config },
    players: st.players.map((p) => ({ cards: p.cards.slice(), revealed: p.revealed.slice(), coins: p.coins })),
    deck: st.deck.slice(),
    pending: st.pending ? { ...st.pending, eligible: st.pending.eligible.slice(), passed: st.pending.passed.slice(), drawn: st.pending.drawn.slice() } : null,
    log: st.log.slice(),
  };
}

export const aliveSeats = (s: GameState): number[] => s.players.map((p, i) => (p.cards.length > 0 ? i : -1)).filter((i) => i >= 0);
const isAlive = (s: GameState, seat: number): boolean => seat >= 0 && seat < s.players.length && s.players[seat].cards.length > 0;

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  const n = config.numPlayers;
  const rules = PLAYER_COUNT_RULES[n];
  const rng = makeRng(config.seed);
  const deck = shuffle(fullDeck(), rng.next);
  const first = Math.floor(rng.next() * n);
  const players = [];
  for (let seat = 0; seat < n; seat++) {
    players.push({ cards: deck.splice(0, rules.influence), revealed: [] as Role[], coins: rules.startCoins[(seat - first + n) % n] });
  }
  const events: GameEvent[] = [
    { type: "start", first, coins: players.map((p) => p.coins), influence: rules.influence },
    { type: "turn", seat: first },
  ];
  const state: GameState = {
    config: { ...config },
    phase: "action",
    turn: first,
    players,
    deck,
    pending: null,
    winner: null,
    log: events.slice(),
    turnNo: 0,
    stageVersion: 0,
    rngState: rng.state,
    version: 0,
  };
  return { state, events };
}

// ------------------------------------------------------------------ helpers (mutate a working copy)

function shuffleDeck(s: GameState): void {
  const rng = makeRng(s.rngState);
  s.deck = shuffle(s.deck, rng.next);
  s.rngState = rng.state;
}

function emitCoins(s: GameState, events: GameEvent[], seat: number, delta: number, other: number | null): void {
  if (delta === 0) return;
  s.players[seat].coins += delta;
  if (other !== null) s.players[other].coins -= delta;
  events.push({ type: "coins", seat, delta, other });
}

function endTurn(s: GameState, events: GameEvent[]): void {
  s.pending = null;
  if (aliveSeats(s).length <= 1) return finishGame(s, events);
  let next = s.turn;
  do next = (next + 1) % s.config.numPlayers;
  while (!isAlive(s, next));
  s.turn = next;
  s.turnNo++;
  s.phase = "action";
  events.push({ type: "turn", seat: next });
}

function finishGame(s: GameState, events: GameEvent[]): void {
  const alive = aliveSeats(s);
  s.phase = "gameOver";
  s.pending = null;
  s.winner = alive[0] ?? s.turn;
  events.push({ type: "gameOver", winner: s.winner });
}

function openWindow(s: GameState, events: GameEvent[], stage: WindowStage): void {
  const p = s.pending!;
  const info = ACTIONS[p.kind];
  let eligible: number[];
  if (stage === "challengeAction") eligible = aliveSeats(s).filter((i) => i !== p.actor);
  else if (stage === "block") {
    eligible = info.targetBlocksOnly ? (p.target !== null && isAlive(s, p.target) ? [p.target] : []) : aliveSeats(s).filter((i) => i !== p.actor);
  } else eligible = aliveSeats(s).filter((i) => i !== p.blocker);
  p.stage = stage;
  p.eligible = eligible;
  p.passed = [];
  s.phase = "window";
  if (eligible.length === 0) closeWindow(s, events, false);
}

/** Nobody objected (everyone allowed, or the window timed out). */
function closeWindow(s: GameState, events: GameEvent[], announce = true): void {
  const p = s.pending!;
  const stage = p.stage;
  if (announce && stage) events.push({ type: "allowed", stage });
  p.stage = null;
  p.eligible = [];
  p.passed = [];
  if (stage === "challengeAction") return toBlock(s, events);
  if (stage === "block") return execute(s, events);
  // challengeBlock: the block stands
  events.push({ type: "fail", kind: p.kind, reason: "blocked" });
  endTurn(s, events);
}

function toBlock(s: GameState, events: GameEvent[]): void {
  const info = ACTIONS[s.pending!.kind];
  if (info.blockers.length > 0) openWindow(s, events, "block");
  else execute(s, events);
}

function execute(s: GameState, events: GameEvent[]): void {
  const p = s.pending!;
  s.phase = "action";
  switch (p.kind) {
    case "aid":
      emitCoins(s, events, p.actor, 2, null);
      break;
    case "tax":
      emitCoins(s, events, p.actor, 3, null);
      break;
    case "steal":
      if (p.target !== null && isAlive(s, p.target)) emitCoins(s, events, p.actor, Math.min(2, s.players[p.target].coins), p.target);
      break;
    case "assassinate":
    case "overthrow":
      if (p.target !== null && isAlive(s, p.target)) return loseInfluence(s, events, p.target, "end");
      break;
    case "exchange":
      p.drawn = s.deck.splice(0, 2);
      s.phase = "exchange";
      events.push({ type: "exchangeDraw", seat: p.actor });
      return;
    case "income":
      break;
  }
  endTurn(s, events);
}

function loseInfluence(s: GameState, events: GameEvent[], seat: number, resume: Resume): void {
  const p = s.pending!;
  p.loser = seat;
  p.resume = resume;
  p.stage = null;
  p.eligible = [];
  p.passed = [];
  if (s.players[seat].cards.length === 1) return doLose(s, events, seat, 0);
  s.phase = "lose";
}

function doLose(s: GameState, events: GameEvent[], seat: number, idx: number): void {
  const p = s.pending!;
  const pl = s.players[seat];
  const [role] = pl.cards.splice(idx, 1);
  pl.revealed.push(role);
  events.push({ type: "lose", seat, role });
  if (pl.cards.length === 0) {
    events.push({ type: "eliminated", seat, coins: pl.coins });
    pl.coins = 0;
  }
  const resume = p.resume;
  p.loser = null;
  p.resume = null;
  s.phase = "action";
  if (aliveSeats(s).length <= 1) return finishGame(s, events);
  if (resume === "toBlock") return toBlock(s, events);
  if (resume === "execute") return execute(s, events);
  endTurn(s, events);
}

function resolveChallenge(s: GameState, events: GameEvent[], challenger: number): void {
  const p = s.pending!;
  const ctx = p.stage === "challengeAction" ? "action" : "block";
  const claimer = ctx === "action" ? p.actor : p.blocker!;
  const role = (ctx === "action" ? p.claim : p.blockRole) as Role;
  events.push({ type: "challenge", challenger, claimer, role, context: ctx });
  const cp = s.players[claimer];
  const idx = cp.cards.indexOf(role);
  if (idx >= 0) {
    // Proven: the card goes back into the court and the claimer draws a replacement.
    events.push({ type: "proven", seat: claimer, role });
    cp.cards.splice(idx, 1);
    s.deck.push(role);
    shuffleDeck(s);
    cp.cards.splice(idx, 0, s.deck.shift() as Role);
    if (ctx === "block") events.push({ type: "fail", kind: p.kind, reason: "blocked" });
    return loseInfluence(s, events, challenger, ctx === "action" ? "toBlock" : "end");
  }
  events.push({ type: "failed", seat: claimer, role });
  if (ctx === "action") {
    // The action fails; the assassin's fee comes back.
    if (p.cost > 0) emitCoins(s, events, p.actor, p.cost, null);
    events.push({ type: "fail", kind: p.kind, reason: "challenged" });
    return loseInfluence(s, events, claimer, "end");
  }
  return loseInfluence(s, events, claimer, "execute");
}

// ------------------------------------------------------------------ apply

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  if (state.phase === "gameOver") throw new RuleError("bad_phase", "The game is over");
  const s = cloneState(state);
  const events: GameEvent[] = [];
  const p = s.pending;
  switch (action.type) {
    case "act": {
      if (s.phase !== "action") throw new RuleError("bad_phase", "Not your turn to act");
      if (seat !== s.turn || !isAlive(s, seat)) throw new RuleError("not_your_turn", "It is not your turn");
      const info = ACTIONS[action.kind as keyof typeof ACTIONS];
      if (!info) throw new RuleError("bad_action", "Unknown action");
      const me = s.players[seat];
      if (me.coins >= FORCED_OVERTHROW_AT && info.kind !== "overthrow") throw new RuleError("must_overthrow", "You hold 10 or more coins: you must overthrow");
      if (me.coins < info.cost) throw new RuleError("too_poor", "Not enough coins");
      let target: number | null = null;
      if (info.needsTarget) {
        const t = action.target;
        if (typeof t !== "number" || !Number.isInteger(t) || t === seat || !isAlive(s, t)) throw new RuleError("bad_target", "Pick a living opponent");
        target = t;
      }
      if (info.kind === "exchange" && s.deck.length < 2) throw new RuleError("bad_action", "The court deck is too small");
      s.pending = { actor: seat, kind: info.kind, target, claim: info.claim, cost: info.cost, stage: null, blocker: null, blockRole: null, eligible: [], passed: [], loser: null, resume: null, drawn: [] };
      events.push({ type: "action", seat, kind: info.kind, target, claim: info.claim, cost: info.cost });
      if (info.cost > 0) emitCoins(s, events, seat, -info.cost, null);
      if (info.kind === "income") {
        emitCoins(s, events, seat, 1, null);
        endTurn(s, events);
      } else if (info.kind === "overthrow") {
        loseInfluence(s, events, target as number, "end");
      } else if (info.kind === "aid") openWindow(s, events, "block");
      else openWindow(s, events, "challengeAction");
      break;
    }
    case "challenge":
    case "allow":
    case "block": {
      if (s.phase !== "window" || !p || !p.stage) throw new RuleError("bad_phase", "No response window is open");
      if (!p.eligible.includes(seat)) throw new RuleError("not_eligible", "You cannot respond now");
      if (p.passed.includes(seat)) throw new RuleError("already_answered", "You already answered");
      if (action.type === "allow") {
        p.passed.push(seat);
        if (p.passed.length >= p.eligible.length) closeWindow(s, events);
      } else if (action.type === "challenge") {
        if (p.stage === "block") throw new RuleError("bad_action", "There is nothing to challenge");
        resolveChallenge(s, events, seat);
      } else {
        if (p.stage !== "block") throw new RuleError("bad_action", "You cannot block now");
        if (!ACTIONS[p.kind].blockers.includes(action.role)) throw new RuleError("bad_role", "That role cannot block this action");
        p.blocker = seat;
        p.blockRole = action.role;
        events.push({ type: "block", seat, role: action.role, against: p.actor });
        openWindow(s, events, "challengeBlock");
      }
      break;
    }
    case "windowTimeout": {
      if (s.phase !== "window" || !p || !p.stage) throw new RuleError("bad_phase", "No response window is open");
      closeWindow(s, events);
      break;
    }
    case "lose": {
      if (s.phase !== "lose" || !p) throw new RuleError("bad_phase", "Nobody has to lose influence");
      if (seat !== p.loser) throw new RuleError("not_your_turn", "You are not the one choosing");
      if (!Number.isInteger(action.card) || action.card < 0 || action.card >= s.players[seat].cards.length) throw new RuleError("bad_card", "Pick one of your face-down cards");
      doLose(s, events, seat, action.card);
      break;
    }
    case "keep": {
      if (s.phase !== "exchange" || !p) throw new RuleError("bad_phase", "No exchange in progress");
      if (seat !== p.actor) throw new RuleError("not_your_turn", "You are not exchanging");
      const hand = s.players[seat].cards;
      const pool = [...hand, ...p.drawn];
      const keep = action.keep;
      if (!Array.isArray(keep) || keep.length !== hand.length || new Set(keep).size !== keep.length || keep.some((i) => !Number.isInteger(i) || i < 0 || i >= pool.length)) {
        throw new RuleError("bad_keep", `Keep exactly ${hand.length} of the ${pool.length} cards`);
      }
      const kept = new Set(keep);
      s.players[seat].cards = pool.filter((_, i) => kept.has(i));
      s.deck.push(...pool.filter((_, i) => !kept.has(i)));
      shuffleDeck(s);
      p.drawn = [];
      events.push({ type: "exchangeDone", seat });
      endTurn(s, events);
      break;
    }
    default:
      throw new RuleError("bad_action", "Unknown action");
  }
  s.version = state.version + 1;
  const was = state.phase === "window" ? state.pending?.stage : null;
  const now = s.phase === "window" ? s.pending?.stage : null;
  if (now && now !== was) s.stageVersion = s.version;
  s.log.push(...events);
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
  return { state: s, events };
}

export type { Pending };
