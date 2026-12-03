import type { Action, ActiveShow, Card, GameState, HeldCard, PlayerView, ShowKind } from "./types";
import { topValue } from "./types";
import { deckFor } from "./deck";
import { applyAction } from "./game";
import { viewFor } from "./view";
import { chooseInhuman } from "./inhuman";
import { classifyShow, canScoutFrom, handAfterScout, legalShowRanges, showAfterScout } from "./rules";

export type BotLevel = "easy" | "normal" | "hard" | "inhuman";
export type BotLevelName = BotLevel;

/** Per-decision time budgets (ms) used when a connected browser runs the strong bots (online delegation and solo). */
export const CLIENT_BOT_BUDGET_MS = { hard: 60, inhuman: 1500 } as const;

// ------------------------------------------------------------ hand evaluation

function groupCost(g: HeldCard[]): number {
  let m = 10;
  for (const h of g) m = Math.min(m, topValue(h));
  const weak = (10 - m) / 10; // low shows are easier to beat
  const w = g.length <= 2 ? 0.45 : 0.25;
  return 0.7 + w * weak * (g.length === 1 ? 1.2 : 0.8) - 0.12 * Math.min(g.length - 1, 3);
}

/** Cheapest partition of the hand into contiguous valid shows (fewer/bigger/stronger groups = cheaper). */
const partCache = new Map<string, number>();
export function partitionCost(hand: HeldCard[]): number {
  let key = "";
  for (const h of hand) key += String.fromCharCode((h.card.id << 1) + (h.flipped ? 1 : 0));
  const hit = partCache.get(key);
  if (hit !== undefined) return hit;
  if (partCache.size > 60000) partCache.clear();
  const v = partitionCostRaw(hand);
  partCache.set(key, v);
  return v;
}

function partitionCostRaw(hand: HeldCard[]): number {
  const n = hand.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  best[0] = 0;
  for (let j = 0; j < n; j++) {
    if (best[j] === Infinity) continue;
    for (let i = j + 1; i <= n; i++) {
      const g = hand.slice(j, i);
      if (!classifyShow(g)) break; // prefixes of valid shows are valid; first invalid ends the scan
      const c = best[j] + groupCost(g);
      if (c < best[i]) best[i] = c;
    }
  }
  return best[n];
}

interface Ctx {
  view: PlayerView;
  seat: number;
  hand: HeldCard[];
  active: ActiveShow | null;
  n: number;
  limited: boolean; // 2-player variant: scouts cost chips, give no token, same player keeps moving
  cardW: number;
  oppSizes: number[];
  pBeat: (cards: HeldCard[]) => number;
}

function evalHand(ctx: Ctx, hand: HeldCard[], roundEnds = false): number {
  const base = hand.length * ctx.cardW;
  return -(base + (roundEnds ? 0 : partitionCost(hand)));
}

function heuristicPBeat(n: number) {
  const base = [0, 0.55, 0.45, 0.3, 0.2, 0.12, 0.08];
  return (cards: HeldCard[]): number => {
    const kind = classifyShow(cards) ?? "set";
    let m = 10;
    for (const h of cards) m = Math.min(m, topValue(h));
    const k = cards.length;
    const f = Math.max(0.05, Math.min(1.3, 1.5 - m / 6.5));
    let p = base[Math.min(k, 6)] * f * ((n - 1) / 3);
    if (kind === "set" && k > 1) p *= 0.9;
    return Math.max(0.02, Math.min(0.95, p));
  };
}

const TUNE = { scale: 1, blend: 0.3, worlds: 24, lookWorlds: 6, topK: 4, depth: 2, wLook: 0.7, budget: 60 }; // tuned: pure sampling over-estimates beat risk; blend with the heuristic
// ------------------------------------------------------------ opponent sampling (hard)

interface SampleCaps {
  maxLen: number;
  setMin: number[]; // by length: best min top value of a set (0 = none)
  runMin: number[];
}

function capsOf(hands: HeldCard[][]): SampleCaps {
  const caps: SampleCaps = { maxLen: 0, setMin: new Array(14).fill(0), runMin: new Array(14).fill(0) };
  for (const h of hands) {
    for (let i = 0; i < h.length; i++) {
      for (let j = i; j < h.length; j++) {
        const g = h.slice(i, j + 1);
        const kind = classifyShow(g);
        if (!kind) break;
        let m = 10;
        for (const c of g) m = Math.min(m, topValue(c));
        const arr = kind === "set" ? caps.setMin : caps.runMin;
        const len = g.length;
        if (m > arr[len]) arr[len] = m;
        if (len > caps.maxLen) caps.maxLen = len;
      }
    }
  }
  return caps;
}

function capsBeat(caps: SampleCaps, len: number, kind: ShowKind, minTop: number): boolean {
  if (caps.maxLen > len) return true;
  if (len > 13) return false;
  if (kind === "run") {
    if (caps.setMin[len] > 0) return true;
    return caps.runMin[len] > minTop;
  }
  return caps.setMin[len] > minTop;
}

/** Sample full-table worlds (hands per seat, own seat real) consistent with public information. */
function sampleWorlds(view: PlayerView, seat: number, hand: HeldCard[], active: ActiveShow | null, rng: () => number, count: number, exact = false): HeldCard[][][] {
  const n = view.numPlayers;
  const used = new Set<number>(hand.map((h) => h.card.id));
  if (active) for (const h of active.cards) used.add(h.card.id);
  for (const s of view.seats) if (s.seat !== seat && s.opponentSlots) for (const sl of s.opponentSlots) if (sl.known) used.add(sl.known.card.id);
  if (exact && view.capturedIds) for (const id of view.capturedIds) used.add(id);
  const pool: Card[] = deckFor(n).filter((c) => !used.has(c.id));
  const worlds: HeldCard[][][] = [];
  for (let t = 0; t < count; t++) {
    const p = pool.slice();
    const hands: HeldCard[][] = [];
    for (const s of view.seats) {
      if (s.seat === seat || !s.opponentSlots) {
        hands.push(hand);
        continue;
      }
      hands.push(
        s.opponentSlots.map((sl) => {
          if (sl.known) return sl.known;
          if (p.length === 0) return { card: { id: -1 - s.seat, a: 1, b: 2 }, flipped: false };
          const idx = Math.floor(rng() * p.length);
          const card = p[idx];
          p[idx] = p[p.length - 1];
          p.pop();
          return { card, flipped: rng() < 0.5 };
        }),
      );
    }
    worlds.push(hands);
  }
  return worlds;
}

function sampledPBeat(heur: (cards: HeldCard[]) => number, worlds: HeldCard[][][], seat: number) {
  const samples = worlds.length;
  const capsList: SampleCaps[] = worlds.map((w) => capsOf(w.filter((_, i) => i !== seat)));
  const cache = new Map<string, number>();
  return (cards: HeldCard[]): number => {
    const kind = classifyShow(cards) ?? "set";
    let m = 10;
    for (const h of cards) m = Math.min(m, topValue(h));
    const key = `${cards.length}|${kind}|${m}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let c = 0;
    for (const caps of capsList) if (capsBeat(caps, cards.length, kind, m)) c++;
    const ps = Math.min(0.95, TUNE.scale * (c + 0.3) / (samples + 0.6));
    const p = TUNE.blend * ps + (1 - TUNE.blend) * heur(cards);
    cache.set(key, p);
    return p;
  };
}

// ------------------------------------------------------------ option scoring

interface Opt {
  action: Action;
  score: number;
}

function removeRange(hand: HeldCard[], start: number, end: number): HeldCard[] {
  return hand.slice(0, start).concat(hand.slice(end + 1));
}

/** Value of performing a show of hand[start..end] from `hand` against `remaining` cards (already given). */
function showValue(ctx: Ctx, hand: HeldCard[], start: number, end: number, capturedCount: number): number {
  const cards = hand.slice(start, end + 1);
  const rest = removeRange(hand, start, end);
  const len = cards.length;
  let u = capturedCount;
  if (rest.length === 0) {
    // emptying the hand ends the round at once: show is safe, no hand penalty, others keep theirs
    const oppPen = ctx.oppSizes.reduce((a, b) => a + b, 0) / Math.max(1, ctx.n - 1);
    return u + len * ctx.cardW + 3 + 0.2 * oppPen;
  }
  const p = ctx.pBeat(cards);
  u += evalHand(ctx, rest) - evalHand(ctx, ctx.hand);
  // a beaten show hands its cards to someone else
  u -= len * p * 0.9;
  // an unbeaten show gets scouted (tokens) and may end the round with us exempt from the penalty
  u += (1 - p) * ((ctx.limited ? 0 : Math.min(len, ctx.n - 1) * 0.7) + rest.length * 0.4);
  return u;
}

function buildOptions(ctx: Ctx, scoutShowAvailable: boolean, fast = false): Opt[] {
  const { hand, active, seat } = ctx;
  const out: Opt[] = [];
  const cur = active && active.cards.length > 0 ? active.cards : null;
  for (const [start, end] of legalShowRanges(hand, cur)) {
    const sv = showValue(ctx, hand, start, end, cur ? cur.length : 0);
    out.push({ action: { type: "show", start, end }, score: sv });
  }
  if (active && canScoutFrom(active, seat) && (!ctx.limited || ctx.view.seats[seat].scoutChips > 0)) {
    // fast (rollout) mode: only look for a Scout & Show after scouts that are themselves close to the best
    let fastGate = -Infinity;
    if (fast && scoutShowAvailable) {
      const base = evalHand(ctx, hand);
      fastGate = -0.8 - 1.2;
      void base;
    }
    const nextSeat = (seat + 1) % ctx.n;
    for (const fromEnd of ["left", "right"] as const) {
      const remaining = showAfterScout(active, fromEnd);
      const rem = remaining.length > 0 ? remaining : null;
      const ends = !ctx.limited && nextSeat === active.owner;
      for (const flip of [false, true]) {
        for (let insertAt = 0; insertAt <= hand.length; insertAt++) {
          const nh = handAfterScout(hand, active, fromEnd, flip, insertAt);
          const scoutScore = (ctx.limited ? -1.1 : -0.8) + evalHand(ctx, nh, ends) - evalHand(ctx, hand, ends);
          out.push({ action: { type: "scout", fromEnd, flip, insertAt }, score: scoutScore });
          if (scoutShowAvailable && (!fast || scoutScore > fastGate)) {
            for (const [start, end] of legalShowRanges(nh, rem)) {
              if (insertAt < start || insertAt > end) continue; // prune: the scouted card should be part of the show
              const sctx: Ctx = { ...ctx, hand: nh };
              const v = -0.8 - 0.4 + showValue(sctx, nh, start, end, remaining.length) + evalHand(ctx, nh) - evalHand(ctx, hand);
              out.push({ action: { type: "scoutShow", fromEnd, flip, insertAt, start, end }, score: v });
            }
          }
        }
      }
    }
  }
  return out;
}

// ------------------------------------------------------------ entry point

function pickIndex(scores: number[], level: BotLevel, rng: () => number): number {
  const order = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
  if (level === "easy") {
    if (rng() < 0.2) return Math.floor(rng() * scores.length);
    const top = order.slice(0, 3);
    const r = rng();
    return top[r < 0.55 ? 0 : r < 0.85 ? Math.min(1, top.length - 1) : top.length - 1];
  }
  if (level === "normal") {
    let best = -1;
    let bs = -Infinity;
    for (let i = 0; i < scores.length; i++) {
      const s = scores[i] + (rng() - 0.5) * 0.1;
      if (s > bs) {
        bs = s;
        best = i;
      }
    }
    return best;
  }
  return order[0];
}

/** Optional limits for hard's sampling/lookahead (default: none). */
export interface BotOptions {
  /** Stop sampling once this many ms are spent and use the best result so far. Also caps the
   * amount of simulation work (~8 simulated moves per ms) so it holds where clocks do not
   * advance during CPU work (Cloudflare Workers). Always returns a legal action. */
  budgetMs?: number;
}

const nowMs = (): number => {
  const p = (globalThis as unknown as { performance?: { now(): number } }).performance;
  return p ? p.now() : Date.now();
};

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random, opts_?: BotOptions): Action {
  const t0 = nowMs();
  const budget = opts_?.budgetMs;
  const seat = view.viewer;
  if (seat === null) throw new Error("bot needs a seat view");
  const me = view.seats[seat];
  const hand = me.hand;
  if (!hand) throw new Error("bot needs its own hand");
  const n = view.numPlayers;
  if (level === "inhuman") return chooseInhuman(view, rng, budget ?? CLIENT_BOT_BUDGET_MS.inhuman, t0);

  if (view.phase === "flip") {
    if (me.flipDecided) throw new Error("already decided");
    const flipped = hand
      .slice()
      .reverse()
      .map((h) => ({ card: h.card, flipped: !h.flipped }));
    const base: Ctx = mkCtx(view, seat, hand, () => 0);
    const keep = evalHand(base, hand);
    const flip = evalHand(base, flipped);
    let doFlip = flip > keep;
    if (flip === keep) doFlip = rng() < 0.5;
    if (level === "easy" && rng() < 0.3) doFlip = !doFlip;
    return { type: "flipHand", flip: doFlip };
  }
  if (view.phase !== "play" || view.turn !== seat) throw new Error("not this bot's turn");

  const hard = level === "hard";
  const worlds = hard ? sampleWorlds(view, seat, hand, view.active, rng, TUNE.worlds) : [];
  const pBeat = hard ? sampledPBeat(heuristicPBeat(n), worlds, seat) : heuristicPBeat(n);
  const ctx = mkCtx(view, seat, hand, pBeat);
  const opts = buildOptions(ctx, me.scoutShowAvailable);
  if (opts.length === 0) throw new Error("no legal action");
  if (hard && opts.length > 1) {
    const order = opts.map((_, i) => i).sort((x, y) => opts[y].score - opts[x].score).slice(0, TUNE.topK);
    const limit = budget === undefined ? null : { deadline: t0 + budget, simCap: Math.max(8, Math.min(TUNE.budget, Math.floor(budget * 8))) };
    const look = lookaheadScores(view, seat, ctx, order.map((i) => opts[i].action), worlds.slice(0, TUNE.lookWorlds), rng, limit);
    let best = order[0];
    let bs = -Infinity;
    order.forEach((i, k) => {
      const sc = (1 - TUNE.wLook) * opts[i].score + TUNE.wLook * look[k];
      if (sc > bs) {
        bs = sc;
        best = i;
      }
    });
    return opts[best].action;
  }
  const idx = pickIndex(
    opts.map((o) => o.score),
    level,
    rng,
  );
  return opts[idx].action;
}

function mkCtx(view: PlayerView, seat: number, hand: HeldCard[], pBeat: (c: HeldCard[]) => number): Ctx {
  const oppSizes = view.seats.filter((s) => s.seat !== seat).map((s) => s.handSize);
  const minOpp = Math.min(...oppSizes);
  return {
    view,
    seat,
    hand,
    active: view.active,
    n: view.numPlayers,
    limited: view.limitedScouts,
    cardW: minOpp <= 2 ? 1.25 : 1,
    oppSizes,
    pBeat,
  };
}

// ------------------------------------------------------------ 1-ply lookahead (hard)

function lookaheadScores(
  view: PlayerView,
  seat: number,
  ctx: Ctx,
  actions: Action[],
  worlds: HeldCard[][][],
  rng: () => number,
  limit: { deadline: number; simCap: number } | null = null,
): number[] {
  const n = view.numPlayers;
  const totalsSum = new Array<number>(actions.length).fill(0);
  let simCalls = 0;
  let done = 0;
  for (const hands of worlds) {
    if (limit) {
      if (nowMs() > limit.deadline || (done >= 1 && simCalls > limit.simCap)) break;
    } else if (done >= 2 && simCalls > TUNE.budget) break; // deterministic work cap keeps decisions fast
    done++;
    const state = stateFromWorld(view, seat, hands);
    actions.forEach((a, k) => {
      let st: GameState;
      try {
        st = applyAction(state, seat, a).state;
      } catch {
        totalsSum[k] -= 50;
        return;
      }
      let myTurns = 0;
      let guard = 0;
      while (st.phase === "play" && guard++ < 400) {
        if (limit && nowMs() > limit.deadline) break;
        if (st.turn === seat && myTurns++ >= TUNE.depth) break;
        const t = st.turn;
        simCalls++;
        st = applyAction(st, t, chooseBotAction(viewFor(st, t), "normal", rng)).state;
      }
      const p = st.players[seat];
      if (st.phase !== "play") {
        // round over: exact round score, minus a share of the best opponent's
        totalsSum[k] += p.roundScores[p.roundScores.length - 1] - 0.15 * Math.max(...st.players.filter((_, i) => i !== seat).map((q) => q.roundScores[q.roundScores.length - 1]));
      } else {
        totalsSum[k] += p.captured + p.scoutTokens + evalHand(ctx, p.hand);
      }
    });
  }
  const w = Math.max(1, done);
  const mine = view.seats[seat];
  const base = mine.captured + mine.scoutTokens + evalHand(ctx, ctx.hand);
  return totalsSum.map((v) => v / w - base);
}

/** Full game state for a sampled world (hands per seat; seat's own hand is real). Play phase, `seat` to move. */
export function stateFromWorld(view: PlayerView, seat: number, hands: HeldCard[][]): GameState {
  const n = view.numPlayers;
  return {
    config: { numPlayers: n as GameState["config"]["numPlayers"], seed: 0 },
    round: view.round,
    totalRounds: view.totalRounds,
    phase: "play",
    startSeat: view.startSeat,
    turn: seat,
    active: view.active,
    players: view.seats.map((s, i) => ({
      hand: hands[i],
      handPublic: s.seat === seat ? hands[i].map(() => false) : s.opponentSlots!.map((sl) => sl.known !== null),
      captured: s.captured,
      scoutTokens: s.scoutTokens,
      scoutShowAvailable: s.scoutShowAvailable,
      scoutShowUses: s.scoutShowUses,
      scoutChips: s.scoutChips,
      flipDecided: true,
      roundScores: s.roundScores,
    })),
    rngState: 0,
    roundEnder: null,
    version: view.version,
    capturedIds: view.capturedIds,
  };
}

/** Candidate actions for the viewer ranked by the heuristic (normal-level beat model), best first. */
export function rankedActions(view: PlayerView): { action: Action; score: number }[] {
  const seat = view.viewer!;
  const me = view.seats[seat];
  const ctx = mkCtx(view, seat, me.hand!, heuristicPBeat(view.numPlayers));
  return buildOptions(ctx, me.scoutShowAvailable).sort((a, b) => b.score - a.score);
}

/** Sample worlds consistent with the view (see sampleWorlds). */
export function sampleWorldsFor(view: PlayerView, rng: () => number, count: number): HeldCard[][][] {
  const seat = view.viewer!;
  return sampleWorlds(view, seat, view.seats[seat].hand!, view.active, rng, count, true);
}

/** Sample opponent hands for a flip-phase view (nothing public yet except own hand). */
export function sampleFlipWorlds(view: PlayerView, rng: () => number, count: number): HeldCard[][][] {
  const seat = view.viewer!;
  return sampleWorlds(view, seat, view.seats[seat].hand!, null, rng, count, true);
}

/** Cheaper "normal" policy for search rollouts (same decisions in nearly all positions, far less work). */
export function rolloutAction(view: PlayerView, rng: () => number): Action {
  const seat = view.viewer!;
  const me = view.seats[seat];
  const hand = me.hand!;
  if (view.phase === "flip") {
    const flipped = hand.slice().reverse().map((h) => ({ card: h.card, flipped: !h.flipped }));
    const base = mkCtx(view, seat, hand, () => 0);
    const a = evalHand(base, hand), b = evalHand(base, flipped);
    return { type: "flipHand", flip: a === b ? rng() < 0.5 : b > a };
  }
  const ctx = mkCtx(view, seat, hand, heuristicPBeat(view.numPlayers));
  const opts = buildOptions(ctx, me.scoutShowAvailable, true);
  if (opts.length === 0) throw new Error("no legal action");
  return opts[pickIndex(opts.map((o) => o.score), "normal", rng)].action;
}
