import type { Action, ActiveShow, Card, HeldCard, PlayerView, ShowKind } from "./types";
import { topValue } from "./types";
import { deckFor } from "./deck";
import { classifyShow, canScoutFrom, handAfterScout, legalShowRanges, showAfterScout } from "./rules";

export type BotLevel = "easy" | "normal" | "hard";

// ------------------------------------------------------------ hand evaluation

function groupCost(g: HeldCard[]): number {
  let m = 10;
  for (const h of g) m = Math.min(m, topValue(h));
  const weak = (10 - m) / 10; // low shows are easier to beat
  const w = g.length <= 2 ? 0.45 : 0.25;
  return 0.7 + w * weak * (g.length === 1 ? 1.2 : 0.8) - 0.12 * Math.min(g.length - 1, 3);
}

/** Cheapest partition of the hand into contiguous valid shows (fewer/bigger/stronger groups = cheaper). */
export function partitionCost(hand: HeldCard[]): number {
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

const TUNE = { scale: 1, blend: 0.3 }; // tuned: pure sampling over-estimates beat risk; blend with the heuristic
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

function sampledPBeat(
  heur: (cards: HeldCard[]) => number,
  view: PlayerView, seat: number, hand: HeldCard[], active: ActiveShow | null, rng: () => number, samples: number) {
  const n = view.numPlayers;
  const used = new Set<number>(hand.map((h) => h.card.id));
  if (active) for (const h of active.cards) used.add(h.card.id);
  for (const s of view.seats) if (s.seat !== seat && s.opponentSlots) for (const sl of s.opponentSlots) if (sl.known) used.add(sl.known.card.id);
  const pool: Card[] = deckFor(n).filter((c) => !used.has(c.id));
  const capsList: SampleCaps[] = [];
  for (let t = 0; t < samples; t++) {
    const p = pool.slice();
    const hands: HeldCard[][] = [];
    for (const s of view.seats) {
      if (s.seat === seat || !s.opponentSlots) continue;
      const h: HeldCard[] = s.opponentSlots.map((sl) => {
        if (sl.known) return sl.known;
        if (p.length === 0) return { card: { id: -1, a: 1, b: 2 }, flipped: false };
        const idx = Math.floor(rng() * p.length);
        const card = p[idx];
        p[idx] = p[p.length - 1];
        p.pop();
        return { card, flipped: rng() < 0.5 };
      });
      hands.push(h);
    }
    capsList.push(capsOf(hands));
  }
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
  u += (1 - p) * (Math.min(len, ctx.n - 1) * 0.7 + rest.length * 0.4);
  return u;
}

function buildOptions(ctx: Ctx, scoutShowAvailable: boolean): Opt[] {
  const { hand, active, seat } = ctx;
  const out: Opt[] = [];
  const cur = active && active.cards.length > 0 ? active.cards : null;
  for (const [start, end] of legalShowRanges(hand, cur)) {
    const sv = showValue(ctx, hand, start, end, cur ? cur.length : 0);
    out.push({ action: { type: "show", start, end }, score: sv });
  }
  if (active && canScoutFrom(active, seat)) {
    const nextSeat = (seat + 1) % ctx.n;
    for (const fromEnd of ["left", "right"] as const) {
      const remaining = showAfterScout(active, fromEnd);
      const rem = remaining.length > 0 ? remaining : null;
      const ends = nextSeat === active.owner;
      for (const flip of [false, true]) {
        for (let insertAt = 0; insertAt <= hand.length; insertAt++) {
          const nh = handAfterScout(hand, active, fromEnd, flip, insertAt);
          const scoutScore = -0.8 + evalHand(ctx, nh, ends) - evalHand(ctx, hand, ends);
          out.push({ action: { type: "scout", fromEnd, flip, insertAt }, score: scoutScore });
          if (scoutShowAvailable) {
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

export function chooseBotAction(view: PlayerView, level: BotLevel, rng: () => number = Math.random): Action {
  const seat = view.viewer;
  if (seat === null) throw new Error("bot needs a seat view");
  const me = view.seats[seat];
  const hand = me.hand;
  if (!hand) throw new Error("bot needs its own hand");
  const n = view.numPlayers;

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

  const pBeat =
    level === "hard"
      ? sampledPBeat(heuristicPBeat(n), view, seat, hand, view.active, rng, 24)
      : heuristicPBeat(n);
  const ctx = mkCtx(view, seat, hand, pBeat);
  const opts = buildOptions(ctx, me.scoutShowAvailable);
  if (opts.length === 0) throw new Error("no legal action");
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
    cardW: minOpp <= 2 ? 1.25 : 1,
    oppSizes,
    pBeat,
  };
}
