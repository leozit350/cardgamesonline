import type { Action, ApplyResult, Card, Fact, GameConfig, GameEvent, GameState, Modifier, SignalChoice, TaskInstance } from "./types";
import { DECK_SIZE, PLAYER_COUNT_RULES, SUITS, SUIT_MAX, isPlayerCount, type PlayerCount } from "./playerCounts";
import { RuleError, TRUMP4_ID, buildDeck, cardById, legalPlays, sortHand, trickWinner, trueFacts } from "./rules";
import { clone } from "./clone";
import { makeRng, shuffle } from "./rng";
import { buildOffer, dealIsDead, isCaptainBarred, resolveTasks, taskById } from "./tasks";
import { campaignModifiers, campaignTarget, clampMission, clampTarget } from "./missions";

const FACTS: readonly Fact[] = ["highest", "lowest", "only"];

export function hasModifier(state: Pick<GameState, "modifiers">, type: Modifier["type"]): boolean {
  return state.modifiers.some((m) => m.type === type);
}

interface Carry {
  /** Retry of a failed mission: keep these tasks (ids and order tokens) instead of drawing new ones. */
  tasks?: { id: string; order?: number }[];
  signalActive?: boolean;
}

function deal(
  config: GameConfig,
  mission: number,
  attempt: number,
  completed: number,
  campaignComplete: boolean,
  rngState: number,
  version: number,
  carry: Carry = {},
): ApplyResult {
  const rng = makeRng(rngState);
  const n = config.numPlayers;
  const rules = PLAYER_COUNT_RULES[n];
  const campaign = config.mode === "campaign";
  const target = campaign ? campaignTarget(mission, n) : clampTarget(config.targetDifficulty, n);
  const modifiers = campaign ? campaignModifiers(mission) : [];
  const ord = modifiers.find((m) => m.type === "ordered");
  const extra = modifiers.some((m) => m.type === "captainExtra") ? 1 : 0;
  // tasks first: the playing cards are reshuffled until the deal suits them (summit conditions)
  let tasks: TaskInstance[];
  if (carry.tasks) tasks = carry.tasks.map((t) => ({ id: t.id, owner: null, status: "pending" as const, ...(t.order !== undefined ? { order: t.order } : {}) }));
  else {
    const offer = buildOffer(n, target, () => rng.next(), { total: rules.totalTricks, captainPicks: extra });
    tasks = offer.map((d, i) => {
      const t: TaskInstance = { id: d.id, owner: null, status: "pending" };
      if (ord && ord.type === "ordered" && i < ord.count) t.order = i + 1;
      return t;
    });
  }
  for (const t of tasks) if (taskById(t.id).spec.kind === "predict") t.prediction = null;
  const specs = tasks.map((t) => taskById(t.id).spec);
  let hands: Card[][] = [];
  let redeals = -1;
  do {
    redeals++;
    const deck = shuffle(buildDeck(), () => rng.next());
    const extraSeat = Math.floor(rng.next() * n);
    hands = [];
    let pos = 0;
    for (let i = 0; i < n; i++) {
      const size = rules.baseHand + (i === extraSeat ? rules.extraCards : 0);
      hands.push(sortHand(deck.slice(pos, pos + size)));
      pos += size;
    }
  } while (redeals < 60 && dealIsDead(specs, hands));
  let captain = 0;
  for (let i = 0; i < n; i++) if (hands[i].some((c) => c.id === TRUMP4_ID)) captain = i;
  const state: GameState = {
    config: { ...config },
    mission,
    attempt,
    completed,
    campaignComplete,
    phase: "draft",
    modifiers,
    target,
    captain,
    turn: captain,
    leader: captain,
    draftExtra: extra > 0,
    passAllowed: tasks.length < n,
    signalActive: !!carry.signalActive,
    hands,
    tasks,
    signal: null,
    commUsed: Array.from({ length: n }, () => false),
    comms: [],
    trick: [],
    tricks: [],
    totalTricks: rules.totalTricks,
    result: null,
    rngState: rng.state,
    version,
  };
  const events: GameEvent[] = [
    { type: "missionStart", mission, attempt, captain, handSizes: hands.map((h) => h.length), modifiers: modifiers.map((m) => ({ ...m })), target, totalTricks: rules.totalTricks, ...(redeals > 0 ? { redeals } : {}) },
    { type: "taskOffer", tasks: tasks.map((t) => ({ id: t.id, ...(t.order !== undefined ? { order: t.order } : {}) })) },
  ];
  if (tasks.length === 0) startAfterDraft(state, events);
  return { state, events };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  const mission = config.mode === "campaign" ? clampMission(config.mission) : 1;
  return deal(config, mission, 1, 0, false, config.seed, 0);
}

/**
 * After a finished mission: a won mission advances the campaign. A lost one is dealt again; the tasks stay
 * the same unless `newTasks` asks for fresh ones (the rulebook leaves that choice to the players).
 */
export function nextMission(state: GameState, opts: { newTasks?: boolean } = {}): ApplyResult {
  if (state.phase !== "missionEnd" || !state.result) throw new RuleError("bad_phase", "mission is not finished");
  const won = state.result.success;
  const campaign = state.config.mode === "campaign";
  const mission = won && campaign ? Math.min(state.mission + 1, 30) : state.mission;
  const carry: Carry = won ? {} : { signalActive: state.signalActive, ...(opts.newTasks ? {} : { tasks: state.tasks.map((t) => ({ id: t.id, ...(t.order !== undefined ? { order: t.order } : {}) })) }) };
  return deal(state.config, mission, won ? 1 : state.attempt + 1, state.completed, state.campaignComplete, state.rngState, state.version + 1, carry);
}

function startAfterDraft(s: GameState, events: GameEvent[]): void {
  const n = s.config.numPlayers;
  s.phase = "signal";
  s.signal = { step: "vote", votes: Array.from({ length: n }, () => null), direction: null, used: false, picks: Array.from({ length: n }, () => null), received: Array.from({ length: n }, () => null) };
  s.turn = s.captain;
  void events;
}

/** Once the signal is settled: predict tasks need their numbers first, then the first trick starts. */
function afterSignal(s: GameState): void {
  if (s.tasks.some((t) => t.prediction === null)) {
    s.phase = "predict";
    s.turn = -1;
  } else startPlay(s);
}

function startPlay(s: GameState): void {
  s.phase = "play";
  s.leader = s.captain;
  s.turn = s.captain;
  s.trick = [];
  openReveal(s);
}

/**
 * Reveal window: before a trick starts every seat that can still communicate must communicate or pass before the
 * leader may lead. Seats whose token is used, with communication off, or with nothing worth saying (under two
 * cards, only summits) are skipped; with nobody pending there is no window.
 */
function openReveal(s: GameState): void {
  s.revealPending = [];
  if (hasModifier(s, "noComm")) return;
  s.hands.forEach((h, i) => {
    if (!s.commUsed[i] && h.length >= 2 && h.some((c) => c.suit !== "trump")) s.revealPending!.push(i);
  });
}

function endMission(s: GameState, events: GameEvent[], success: boolean, reason: "allDone" | "taskFailed" | "outOfOrder" | "cardsPlayed", failedTask: number | null): void {
  s.phase = "missionEnd";
  s.turn = -1;
  s.result = { success, reason, failedTask, tricksPlayed: s.tricks.length, ...(success ? { attempts: s.attempt + (s.signalActive ? 1 : 0) } : {}) };
  if (success) {
    s.completed++;
    if (s.config.mode === "campaign" && s.mission >= 30) s.campaignComplete = true;
  }
  events.push({ type: "missionEnd", ...s.result, mission: s.mission, campaignComplete: s.campaignComplete });
}

function handIndexOf(hand: readonly Card[], id: number): number {
  return hand.findIndex((c) => c.id === id);
}

export function apply(prev: GameState, seat: number, action: Action): ApplyResult {
  const s = clone(prev);
  const n = s.config.numPlayers;
  const events: GameEvent[] = [];
  if (!Number.isInteger(seat) || seat < 0 || seat >= n) throw new RuleError("bad_seat", "no such seat");

  switch (action.type) {
    case "takeTask": {
      if (s.phase !== "draft") throw new RuleError("bad_phase", "not drafting");
      if (s.turn !== seat) throw new RuleError("not_your_turn", "not your turn");
      const t = s.tasks[action.taskIndex];
      if (!t || t.owner !== null) throw new RuleError("bad_task", "task not available");
      if (!canTake(s, seat, action.taskIndex)) throw new RuleError("captain_barred", "the captain cannot take this task while others remain");
      t.owner = seat;
      events.push({ type: "taskTaken", seat, taskIndex: action.taskIndex, id: t.id });
      if (s.draftExtra && seat === s.captain) s.draftExtra = false;
      else s.turn = (seat + 1) % n;
      if (s.tasks.every((x) => x.owner !== null)) startAfterDraft(s, events);
      break;
    }
    case "passTask": {
      if (s.phase !== "draft") throw new RuleError("bad_phase", "not drafting");
      if (s.turn !== seat) throw new RuleError("not_your_turn", "not your turn");
      if (!canPassTask(s, seat)) throw new RuleError("cannot_pass", "you must take a task");
      events.push({ type: "taskPassed", seat });
      s.turn = (seat + 1) % n;
      break;
    }
    case "signalVote": {
      if (s.phase !== "signal" || !s.signal || s.signal.step !== "vote") throw new RuleError("bad_phase", "no signal vote");
      if (s.turn !== seat) throw new RuleError("not_your_turn", "not your turn");
      const ch: SignalChoice = action.choice;
      if (ch !== "none" && ch !== "left" && ch !== "right") throw new RuleError("bad_action", "unknown choice");
      const earlier = s.signal.votes.find((x) => x !== null && x !== "none");
      if (ch !== "none" && earlier && earlier !== ch) throw new RuleError("direction", "everyone must pass in the same direction");
      s.signal.votes[seat] = ch;
      events.push({ type: "signalVote", seat, choice: ch });
      if (ch === "none") {
        events.push({ type: "signalOff" });
        afterSignal(s);
      } else if (s.signal.votes.every((x) => x === ch)) {
        s.signal.used = true;
        s.signal.direction = ch;
        s.signal.step = "pass";
        s.signalActive = true;
        s.turn = -1;
      } else s.turn = (seat + 1) % n;
      break;
    }
    case "passCard": {
      if (s.phase !== "signal" || !s.signal || s.signal.step !== "pass") throw new RuleError("bad_phase", "no card passing now");
      if (s.signal.picks[seat] !== null) throw new RuleError("already_picked", "card already chosen");
      const c = s.hands[seat].find((x) => x.id === action.cardId);
      if (!c) throw new RuleError("no_card", "card not in hand");
      if (c.suit === "trump") throw new RuleError("trump_pass", "trumps cannot be passed");
      s.signal.picks[seat] = c.id;
      events.push({ type: "cardPassed", seat });
      if (s.signal.picks.every((p) => p !== null)) {
        const picks = s.signal.picks as number[];
        const dir = s.signal.direction === "right" ? -1 : 1;
        const newHands = s.hands.map((h, i) => {
          const from = (i - dir + n) % n; // the seat that passes to i
          const kept = h.filter((x) => x.id !== picks[i]);
          kept.push(cardById(picks[from]));
          s.signal!.received[i] = picks[from];
          return sortHand(kept);
        });
        s.hands = newHands;
        s.signal.step = "done";
        events.push({ type: "signalDone", direction: s.signal.direction ?? "left" });
        afterSignal(s);
      }
      break;
    }
    case "predict": {
      if (s.phase !== "predict") throw new RuleError("bad_phase", "no predictions now");
      const t = s.tasks[action.taskIndex];
      if (!t || t.owner !== seat || taskById(t.id).spec.kind !== "predict") throw new RuleError("bad_task", "not your prediction task");
      if (t.prediction !== null && t.prediction !== undefined) throw new RuleError("already_predicted", "prediction already made");
      if (!Number.isInteger(action.n) || action.n < 0 || action.n > s.totalTricks) throw new RuleError("bad_prediction", "number of tricks out of range");
      t.prediction = action.n;
      const spec = taskById(t.id).spec;
      events.push({ type: "predicted", seat, taskIndex: action.taskIndex, n: spec.kind === "predict" && spec.hidden ? null : action.n });
      if (!s.tasks.some((x) => x.prediction === null)) startPlay(s);
      break;
    }
    case "communicate": {
      if (s.phase !== "play" && s.phase !== "predict") throw new RuleError("bad_phase", "not in play");
      if (hasModifier(s, "noComm")) throw new RuleError("no_comm", "communication is disabled in this mission");
      if (s.trick.length > 0) throw new RuleError("trick_started", "communicate before the trick starts");
      if (s.commUsed[seat]) throw new RuleError("comm_used", "communication already used");
      const c = s.hands[seat].find((x) => x.id === action.cardId);
      if (!c) throw new RuleError("no_card", "card not in hand");
      if (c.suit === "trump") throw new RuleError("trump_comm", "trumps cannot be communicated");
      if (!FACTS.includes(action.fact) || !trueFacts(s.hands[seat], c).includes(action.fact)) throw new RuleError("false_fact", "that is not true of the card");
      s.commUsed[seat] = true;
      if (s.revealPending) s.revealPending = s.revealPending.filter((x) => x !== seat);
      s.comms.push({ seat, card: c, fact: action.fact, at: s.tricks.length });
      events.push({ type: "communicate", seat, card: c, fact: action.fact });
      break;
    }
    case "passReveal": {
      if (s.phase !== "play" || s.trick.length > 0) throw new RuleError("bad_phase", "no reveal window now");
      if (!s.revealPending?.includes(seat)) throw new RuleError("not_pending", "you are not asked to reveal");
      s.revealPending = s.revealPending.filter((x) => x !== seat);
      events.push({ type: "revealPass", seat });
      break;
    }
    case "play": {
      if (s.phase !== "play") throw new RuleError("bad_phase", "not in play");
      if (s.turn !== seat) throw new RuleError("not_your_turn", "not your turn");
      if (s.revealPending && s.revealPending.length > 0) throw new RuleError("reveal_window", "waiting for everyone to reveal or pass");
      const hand = s.hands[seat];
      const idx = handIndexOf(hand, action.cardId);
      if (idx < 0) throw new RuleError("no_card", "card not in hand");
      const card = hand[idx];
      if (!legalPlays(hand, s.trick).some((c) => c.id === card.id)) throw new RuleError("must_follow", "you must follow suit");
      hand.splice(idx, 1);
      s.trick.push({ seat, card });
      events.push({ type: "play", seat, card, handIndex: idx });
      if (s.trick.length < n) {
        s.turn = (seat + 1) % n;
        break;
      }
      const winner = trickWinner(s.trick).seat;
      const rec = { index: s.tricks.length, leader: s.leader, plays: s.trick, winner };
      s.tricks.push(rec);
      s.trick = [];
      s.leader = winner;
      s.turn = winner;
      events.push({ type: "trickWon", winner, index: rec.index, plays: rec.plays.map((p) => ({ ...p })) });
      const res = resolveTasks(s.tasks, { n, captain: s.captain, total: s.totalTricks, tricks: s.tricks });
      let failed: number | null = null;
      let ooo = false;
      res.forEach((r, i) => {
        const t = s.tasks[i];
        if (t.status !== "pending" || r.status === "pending") return;
        t.status = r.status;
        if (r.status === "done") events.push({ type: "taskDone", taskIndex: i, id: t.id, owner: t.owner as number });
        else {
          events.push({ type: "taskFailed", taskIndex: i, id: t.id, owner: t.owner as number, ...(r.outOfOrder ? { outOfOrder: true } : {}) });
          if (failed === null) {
            failed = i;
            ooo = r.outOfOrder;
          }
        }
      });
      if (failed !== null) endMission(s, events, false, ooo ? "outOfOrder" : "taskFailed", failed);
      else if (s.tasks.every((t) => t.status === "done")) endMission(s, events, true, "allDone", null);
      else if (s.tricks.length >= s.totalTricks) endMission(s, events, false, "cardsPlayed", s.tasks.findIndex((t) => t.status === "pending"));
      else openReveal(s);
      break;
    }
    default:
      throw new RuleError("bad_action", "unknown action");
  }
  s.version = prev.version + 1;
  return { state: s, events };
}

/**
 * With fewer tasks than players a seat may pass, as long as enough seats come after it in this round to take
 * every remaining task (all tasks must be taken once everybody has had a turn).
 */
export function canPassTask(s: GameState, seat: number): boolean {
  if (!s.passAllowed || s.draftExtra) return false;
  const remaining = s.tasks.filter((t) => t.owner === null).length;
  const after = (s.captain + s.config.numPlayers - seat - 1) % s.config.numPlayers;
  return remaining <= after;
}

/** The captain may not take a task he cannot complete unless nothing else is left. */
function canTake(s: GameState, seat: number, idx: number): boolean {
  if (seat !== s.captain || !isCaptainBarred(taskById(s.tasks[idx].id).spec)) return true;
  return s.tasks.every((t, i) => t.owner !== null || i === idx || isCaptainBarred(taskById(t.id).spec));
}

/** Seats that must act right now (several during the signal pass step and the prediction step). */
export function seatsToAct(state: GameState): number[] {
  const n = state.config.numPlayers;
  const all = Array.from({ length: n }, (_, i) => i);
  if (state.phase === "play" && state.trick.length === 0 && state.revealPending && state.revealPending.length > 0) return state.revealPending.slice();
  if (state.phase === "draft" || state.phase === "play") return state.turn >= 0 ? [state.turn] : [];
  if (state.phase === "signal" && state.signal) {
    if (state.signal.step === "vote") return [state.turn];
    if (state.signal.step === "pass") return all.filter((i) => state.signal!.picks[i] === null);
  }
  if (state.phase === "predict") return all.filter((i) => state.tasks.some((t) => t.owner === i && t.prediction === null));
  return [];
}

/** Every legal action of `seat` right now (not only when it is their turn: communicating is open to all). */
export function legalActions(state: GameState, seat: number): Action[] {
  const out: Action[] = [];
  if (seat < 0 || seat >= state.config.numPlayers) return out;
  if (state.phase === "draft") {
    if (state.turn === seat) {
      state.tasks.forEach((t, i) => t.owner === null && canTake(state, seat, i) && out.push({ type: "takeTask", taskIndex: i }));
      if (canPassTask(state, seat)) out.push({ type: "passTask" });
    }
  } else if (state.phase === "signal" && state.signal) {
    if (state.signal.step === "vote") {
      if (state.turn === seat) {
        const earlier = state.signal.votes.find((x) => x !== null && x !== "none");
        out.push({ type: "signalVote", choice: "none" });
        for (const d of ["left", "right"] as const) if (!earlier || earlier === d) out.push({ type: "signalVote", choice: d });
      }
    } else if (state.signal.step === "pass" && state.signal.picks[seat] === null) {
      for (const c of state.hands[seat]) if (c.suit !== "trump") out.push({ type: "passCard", cardId: c.id });
    }
  } else if (state.phase === "predict") {
    state.tasks.forEach((t, i) => {
      if (t.owner === seat && t.prediction === null) for (let k = 0; k <= state.totalTricks; k++) out.push({ type: "predict", taskIndex: i, n: k });
    });
    if (!state.commUsed[seat] && !hasModifier(state, "noComm")) for (const c of state.hands[seat]) for (const f of trueFacts(state.hands[seat], c)) out.push({ type: "communicate", cardId: c.id, fact: f });
  } else if (state.phase === "play") {
    const hand = state.hands[seat];
    if (state.trick.length === 0 && !state.commUsed[seat] && !hasModifier(state, "noComm")) {
      for (const c of hand) for (const f of trueFacts(hand, c)) out.push({ type: "communicate", cardId: c.id, fact: f });
    }
    if (state.revealPending?.includes(seat)) out.push({ type: "passReveal" });
    if (state.turn === seat && !(state.revealPending && state.revealPending.length > 0)) for (const c of legalPlays(hand, state.trick)) out.push({ type: "play", cardId: c.id });
  }
  return out;
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  return legalActions(state, seat).some((a) => {
    if (a.type !== action.type) return false;
    const x = a as unknown as Record<string, unknown>;
    const y = action as unknown as Record<string, unknown>;
    return Object.keys(x).every((k) => x[k] === y[k]);
  });
}

export function taskTextOf(t: TaskInstance): string {
  return taskById(t.id).text;
}

export { DECK_SIZE };
export type { PlayerCount };
