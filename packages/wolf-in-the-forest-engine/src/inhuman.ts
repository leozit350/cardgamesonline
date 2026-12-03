// Inhuman bot for The Wolf in the Woods: perfect-information Monte Carlo (PIMC).
//
// The bot is honest: it only reads its PlayerView. The hidden cards (the opponent's hand and the
// draw pile) are sampled consistent with everything public:
//   - cards played, the decree card, my own hand,
//   - cards the opponent is known to hold (taken with a Magpie),
//   - suits the opponent showed void in (rebuilt from the trick history),
//   - the "play the 1 or your highest" rule against a led 11 (a played non-1 card was the highest of its suit),
//   - the pile size (the unseen cards that cannot be in the opponent's hand go to the pile).
// Early in a round (more than 5 tricks left) it runs as many rollouts as the budget allows over such sampled deals
// (like the hard bot, but with void/known-card inference and a much larger budget). Late it searches exactly:
// each sampled deal is a perfect-information game that is searched with alpha-beta and a
// transposition table: exactly to the end of the round when few tricks remain, otherwise to a
// horizon that adapts to the time budget with a quick band-targeting playout at the horizon. The
// leaf score is the real scoring curve (trick bands, sevens, and a big bonus when the round ends
// the match). Magpie swaps and Mole draw/bury are searched as ordinary moves. Values are averaged
// over the samples and the best action wins.

import type { Action, Card, PlayerView } from "./types";
import { TRICK_POINTS } from "./playerCounts";
import { applyMut, enumerateActions } from "./game";
import { buildState, ctxFromView, fastAction, scoreActions } from "./bot";
import { sortHand } from "./rules";
import { SUITS } from "./playerCounts";
import { trickWinner } from "./rules";

export interface InhumanOptions {
  budgetMs?: number;
  /** Cap on searched nodes (the clock may not advance during CPU work on some hosts). Default 3000 per ms of budget. */
  maxNodes?: number;
  /** Stop after this many sampled deals (default 120). */
  maxSamples?: number;
  /** Filled in with what the search did (for tests and tuning). */
  stats?: { samples: number; depth: number; nodes: number };
}

declare const performance: { now(): number } | undefined;
const nowMs = (): number => (performance ? performance.now() : Date.now());
const cidx = (c: Card): number => (SUITS as readonly string[]).indexOf(c.suit) * 11 + c.rank - 1;
const cardOf = (i: number): Card => ({ suit: SUITS[(i / 11) | 0], rank: (i % 11) + 1 });
const suitOf = (i: number): number => (i / 11) | 0;
const rankOf = (i: number): number => (i % 11) + 1;

// ---------------------------------------------------------------- zobrist tables

function mkTable(n: number, seed: number): Int32Array {
  const t = new Int32Array(n);
  let a = seed | 0;
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    t[i] = x ^ (x >>> 14);
  }
  return t;
}
const HAND_N = 6 * 2048;
const TH = mkTable(HAND_N, 11);
const TL = mkTable(HAND_N, 22);
// misc: dec(33) led(34) sec(34) turn(2) pend(3) w0(14) sv0(5) sv1(5) pile(8*33) plen(9)
const O_DEC = 0;
const O_LED = O_DEC + 33;
const O_SEC = O_LED + 34;
const O_TURN = O_SEC + 34;
const O_PEND = O_TURN + 2;
const O_W = O_PEND + 3;
const O_SV0 = O_W + 14;
const O_SV1 = O_SV0 + 5;
const O_PILE = O_SV1 + 5;
const O_PLEN = O_PILE + 8 * 33;
const MISC_N = O_PLEN + 9;
const MH = mkTable(MISC_N, 33);
const ML = mkTable(MISC_N, 44);

// ---------------------------------------------------------------- the solver

const FRAME = 40;
const MAX_FRAMES = 96;

class Solver {
  // live state
  hm = new Int32Array(6); // [player*3 + suit] rank bitmask (bit rank-1)
  dec = 0; // decree card index
  led = -1; // first card of the trick in progress
  sec = -1; // second card
  leader = 0; // who played `led`
  turn = 0;
  pend = 0; // 0 none, 1 swap, 2 bury (by `turn`)
  trickNo = 0;
  w = new Int32Array(2);
  sv = new Int32Array(2);
  pile = new Int8Array(12);
  pl = 0;

  me = 0;
  totals = [0, 0];
  target = 21;
  limit = 13; // trickNo at which the search stops and plays out
  nodes = 0;
  tick = 0;
  maxNodes = 0;
  deadline = 0;
  aborted = false;
  tt = new Map<number, number>();
  frames = new Int32Array(MAX_FRAMES * FRAME);
  moves = new Int16Array(MAX_FRAMES * 40);
  keys = new Int32Array(MAX_FRAMES * 40);
  rollSeed = 1;

  // ---- state helpers

  save(d: number): void {
    const f = this.frames;
    const o = d * FRAME;
    for (let i = 0; i < 6; i++) f[o + i] = this.hm[i];
    f[o + 6] = this.dec;
    f[o + 7] = this.led;
    f[o + 8] = this.sec;
    f[o + 9] = this.leader;
    f[o + 10] = this.turn;
    f[o + 11] = this.pend;
    f[o + 12] = this.trickNo;
    f[o + 13] = this.w[0];
    f[o + 14] = this.w[1];
    f[o + 15] = this.sv[0];
    f[o + 16] = this.sv[1];
    f[o + 17] = this.pl;
    for (let i = 0; i < this.pl; i++) f[o + 18 + i] = this.pile[i];
  }

  restore(d: number): void {
    const f = this.frames;
    const o = d * FRAME;
    for (let i = 0; i < 6; i++) this.hm[i] = f[o + i];
    this.dec = f[o + 6];
    this.led = f[o + 7];
    this.sec = f[o + 8];
    this.leader = f[o + 9];
    this.turn = f[o + 10];
    this.pend = f[o + 11];
    this.trickNo = f[o + 12];
    this.w[0] = f[o + 13];
    this.w[1] = f[o + 14];
    this.sv[0] = f[o + 15];
    this.sv[1] = f[o + 16];
    this.pl = f[o + 17];
    for (let i = 0; i < this.pl; i++) this.pile[i] = f[o + 18 + i];
  }

  hash(): number {
    let hi = 0;
    let lo = 0;
    const hm = this.hm;
    for (let i = 0; i < 6; i++) {
      const k = i * 2048 + hm[i];
      hi ^= TH[k];
      lo ^= TL[k];
    }
    let k = O_DEC + this.dec;
    hi ^= MH[k]; lo ^= ML[k];
    k = O_LED + this.led + 1;
    hi ^= MH[k]; lo ^= ML[k];
    k = O_SEC + this.sec + 1;
    hi ^= MH[k]; lo ^= ML[k];
    k = O_TURN + this.turn;
    hi ^= MH[k]; lo ^= ML[k];
    k = O_PEND + this.pend;
    hi ^= MH[k]; lo ^= ML[k];
    k = O_W + this.w[0];
    hi ^= MH[k]; lo ^= ML[k];
    k = O_SV0 + this.sv[0];
    hi ^= MH[k]; lo ^= ML[k];
    k = O_SV1 + this.sv[1];
    hi ^= MH[k]; lo ^= ML[k];
    k = O_PLEN + this.pl;
    hi ^= MH[k]; lo ^= ML[k];
    for (let i = 0; i < this.pl; i++) {
      k = O_PILE + i * 33 + this.pile[i];
      hi ^= MH[k]; lo ^= ML[k];
    }
    return (hi & 0x1fffff) * 4294967296 + (lo >>> 0);
  }

  // ---- rules

  /** Utility from the root player's point of view for a finished round. Integer, scaled by 10. */
  terminal(): number {
    const me = this.me;
    const o = 1 - me;
    const mine = TRICK_POINTS[this.w[me]] + this.sv[me];
    const theirs = TRICK_POINTS[this.w[o]] + this.sv[o];
    const nm = this.totals[0] + mine;
    const no = this.totals[1] + theirs;
    let u = (mine - theirs) * 10;
    if (Math.max(nm, no) >= this.target && nm !== no) u += nm > no ? 1000 : -1000;
    return u;
  }

  /** 0 when the leader's card wins the finished trick, 1 when the follower's does. */
  followerWins(): boolean {
    const a = this.led;
    const b = this.sec;
    const decSuit = suitOf(this.dec);
    const aN = rankOf(a) === 9;
    const bN = rankOf(b) === 9;
    const lone = aN !== bN ? (aN ? 0 : 1) : -1;
    const aT = suitOf(a) === decSuit || lone === 0;
    const bT = suitOf(b) === decSuit || lone === 1;
    if (aT || bT) {
      if (aT && bT) return rankOf(b) > rankOf(a);
      return bT;
    }
    if (suitOf(b) !== suitOf(a)) return false;
    return rankOf(b) > rankOf(a);
  }

  afterPlay(): void {
    if (this.sec < 0) {
      this.turn = 1 - this.turn;
      return;
    }
    const fw = this.followerWins();
    const follower = 1 - this.leader;
    const winner = fw ? follower : this.leader;
    const loser = 1 - winner;
    const sevens = (rankOf(this.led) === 7 ? 1 : 0) + (rankOf(this.sec) === 7 ? 1 : 0);
    const loserCard = loser === this.leader ? this.led : this.sec;
    this.w[winner]++;
    this.sv[winner] += sevens;
    this.trickNo++;
    this.led = -1;
    this.sec = -1;
    this.turn = rankOf(loserCard) === 1 ? loser : winner;
  }

  doPlay(c: number): void {
    const p = this.turn;
    this.hm[p * 3 + suitOf(c)] &= ~(1 << (c % 11));
    if (this.led < 0) {
      this.led = c;
      this.leader = p;
    } else this.sec = c;
    const r = rankOf(c);
    if (r === 3) this.pend = 1;
    else if (r === 5) {
      const d = this.pile[--this.pl];
      this.hm[p * 3 + suitOf(d)] |= 1 << (d % 11);
      this.pend = 2;
    } else this.afterPlay();
  }

  doSwap(c: number): void {
    if (c < 33) {
      const p = this.turn;
      this.hm[p * 3 + suitOf(c)] &= ~(1 << (c % 11));
      this.hm[p * 3 + suitOf(this.dec)] |= 1 << (this.dec % 11);
      this.dec = c;
    }
    this.pend = 0;
    this.afterPlay();
  }

  doBury(c: number): void {
    const p = this.turn;
    this.hm[p * 3 + suitOf(c)] &= ~(1 << (c % 11));
    for (let i = this.pl; i > 0; i--) this.pile[i] = this.pile[i - 1];
    this.pile[0] = c;
    this.pl++;
    this.pend = 0;
    this.afterPlay();
  }

  /** Writes the legal moves into this.moves at `o`; returns the count. move = kind*64 + card (33 = keep the decree). */
  gen(o: number): number {
    const mv = this.moves;
    const p = this.turn;
    let n = 0;
    const hm = this.hm;
    if (this.pend === 1) {
      for (let s = 0; s < 3; s++) {
        let m = hm[p * 3 + s];
        while (m) {
          const b = m & -m;
          m ^= b;
          mv[o + n++] = 64 + s * 11 + (31 - Math.clz32(b));
        }
      }
      mv[o + n++] = 64 + 33;
      return n;
    }
    if (this.pend === 2) {
      for (let s = 0; s < 3; s++) {
        let m = hm[p * 3 + s];
        while (m) {
          const b = m & -m;
          m ^= b;
          mv[o + n++] = 128 + s * 11 + (31 - Math.clz32(b));
        }
      }
      return n;
    }
    const led = this.led;
    // cards that can still interact: both hands, the pile, the decree and the trick in progress
    const live = this.liveMasks;
    for (let st = 0; st < 3; st++) live[st] = hm[st] | hm[3 + st];
    for (let i = 0; i < this.pl; i++) live[suitOf(this.pile[i])] |= 1 << (this.pile[i] % 11);
    live[suitOf(this.dec)] |= 1 << (this.dec % 11);
    if (led >= 0) live[suitOf(led)] |= 1 << (led % 11);
    if (this.sec >= 0) live[suitOf(this.sec)] |= 1 << (this.sec % 11);
    if (led >= 0) {
      const s = suitOf(led);
      const m = hm[p * 3 + s];
      if (m !== 0) {
        if (rankOf(led) === 11) {
          if (m & 1) mv[o + n++] = s * 11;
          const hi = 31 - Math.clz32(m);
          if (hi !== 0) mv[o + n++] = s * 11 + hi;
        } else n = this.suitMoves(o, n, s, m, live[s]);
        return n;
      }
    }
    for (let s = 0; s < 3; s++) n = this.suitMoves(o, n, s, hm[p * 3 + s], live[s]);
    return n;
  }

  liveMasks = new Int32Array(3);

  /** Plays of one suit; of two power-less (even) ranks with only dead cards between them, only the lower is generated. */
  suitMoves(o: number, n: number, s: number, m: number, live: number): number {
    const mv = this.moves;
    let prev = -1;
    while (m) {
      const b = m & -m;
      m ^= b;
      const bit = 31 - Math.clz32(b); // rank - 1
      if (prev >= 0 && (bit & 1) === 1 && (prev & 1) === 1) {
        // ranks bit+1 and prev+1 are both even; merge when no live card lies strictly between
        const between = ((1 << bit) - 1) & ~((1 << (prev + 1)) - 1);
        if ((between & live) === 0) { prev = bit; continue; }
      }
      mv[o + n++] = s * 11 + bit;
      prev = bit;
    }
    return n;
  }

  apply(m: number): void {
    const kind = m >> 6;
    const c = m & 63;
    if (kind === 0) this.doPlay(c);
    else if (kind === 1) this.doSwap(c);
    else this.doBury(c);
  }

  // ---- ordering heuristic

  /** Higher = try first. */
  orderKey(m: number): number {
    const kind = m >> 6;
    const c = m & 63;
    if (kind === 1) return c === 33 ? 50 : 0;
    const r = c === 33 ? 0 : rankOf(c);
    if (kind === 2) return 20 - r; // bury low cards first
    if (this.led >= 0) {
      // follower: cheap winners first, then the rest high to low
      this.sec = c;
      const win = this.followerWins();
      this.sec = -1;
      return win ? 100 - r : r;
    }
    return (suitOf(c) === suitOf(this.dec) ? 20 : 0) + r;
  }

  // ---- search

  /** Playout with a quick band-targeting policy; returns the terminal utility. */
  /** Expected value at the horizon from hand strength against the cards I cannot see (the same idea as the hard bot's evaluation). */
  evalLeaf(): number {
    const me = this.me;
    const o = 1 - me;
    const r = 13 - this.trickNo;
    const trump = suitOf(this.dec);
    const un: number[] = [];
    for (let s = 0; s < 3; s++) {
      let m = this.hm[o * 3 + s];
      while (m) {
        const b = m & -m;
        m ^= b;
        un.push(s * 11 + (31 - Math.clz32(b)));
      }
    }
    for (let i = 0; i < this.pl; i++) un.push(this.pile[i]);
    let sum = 0;
    let cnt = 0;
    for (let s = 0; s < 3; s++) {
      let m = this.hm[me * 3 + s];
      while (m) {
        const b = m & -m;
        m ^= b;
        const c = s * 11 + (31 - Math.clz32(b));
        let w = 0;
        for (const u of un) w += suitOf(u) === s ? (rankOf(c) > rankOf(u) ? 1 : 0) : suitOf(u) === trump ? 0 : 1;
        sum += un.length ? w / un.length : 0.5;
        cnt++;
      }
    }
    const p = cnt ? Math.min(0.95, Math.max(0.05, sum / cnt)) : 0.5;
    return expectedDiffP(this.w[me], r, p) * 10 + (this.sv[me] - this.sv[o]) * 10;
  }

  rollout(d: number): number {
    this.nodes += 12;
    if (leafW() < 1) {
      const e = this.evalLeaf();
      if (leafW() === 0) return e;
      this.save(d);
      let guard = 0;
      while (this.trickNo < 13 && guard++ < 80) this.apply(this.rollMove(d + 1));
      const u = this.terminal();
      this.restore(d);
      return leafW() * u + (1 - leafW()) * e;
    }
    this.save(d);
    let guard = 0;
    while (this.trickNo < 13 && guard++ < 80) this.apply(this.rollMove(d + 1));
    const u = this.terminal();
    this.restore(d);
    return u;
  }

  rollMove(d: number): number {
    const o = d * 40;
    const n = this.gen(o);
    const mv = this.moves;
    if (n === 1) return mv[o];
    const p = this.turn;
    const r = 13 - this.trickNo - 1;
    const t = this.w[p];
    const lead = this.pend === 0 && this.led < 0;
    // aim for the band that maximizes the expected swing: win when one more trick helps
    const want = bandValue(t + 1, r) >= bandValue(t, r);
    if (this.pend === 1) return 64 + 33;
    if (this.pend === 2) {
      let pick = mv[o];
      for (let i = 1; i < n; i++) {
        const a = rankOf(mv[o + i] & 63);
        const b = rankOf(pick & 63);
        if (want ? a < b : a > b) pick = mv[o + i];
      }
      return pick;
    }
    let best = mv[o];
    let bv = -1e9;
    for (let i = 0; i < n; i++) {
      const c = mv[o + i];
      const rk = rankOf(c);
      let v: number;
      if (lead) {
        const base = (suitOf(c) === suitOf(this.dec) ? 100 : 0) + rk;
        v = want ? base : -base;
      } else {
        this.sec = c;
        const win = this.followerWins();
        this.sec = -1;
        if (want) v = win ? 200 - rk : -rk;
        else v = win ? -200 + rk : rk;
      }
      if (v > bv) {
        bv = v;
        best = c;
      }
    }
    return best;
  }

  /** Alpha-beta value from the root player's view. */
  search(d: number, alpha: number, beta: number): number {
    if (this.trickNo >= 13) return this.terminal();
    if (this.trickNo >= this.limit && this.led < 0 && this.pend === 0) return this.rollout(d);
    if (++this.nodes > this.maxNodes) this.aborted = true;
    if ((++this.tick & 1023) === 0 && nowMs() > this.deadline) this.aborted = true;
    if (this.aborted) return 0;
    const key = this.hash();
    const ent = this.tt.get(key);
    let a0 = alpha;
    let b0 = beta;
    if (ent !== undefined) {
      const flag = ent & 3;
      const val = (ent >> 2) - 4000;
      if (flag === 0) return val;
      if (flag === 1) {
        if (val > a0) a0 = val;
      } else if (val < b0) b0 = val;
      if (a0 >= b0) return val;
    }
    const maximize = this.turn === this.me;
    this.save(d);
    const o = d * 40;
    const n = this.gen(o);
    const mv = this.moves;
    const ks = this.keys;
    if (n > 1) {
      for (let i = 0; i < n; i++) ks[o + i] = this.orderKey(mv[o + i]);
      for (let i = 1; i < n; i++) {
        const m = mv[o + i];
        const k = ks[o + i];
        let j = i - 1;
        while (j >= 0 && ks[o + j] < k) {
          mv[o + j + 1] = mv[o + j];
          ks[o + j + 1] = ks[o + j];
          j--;
        }
        mv[o + j + 1] = m;
        ks[o + j + 1] = k;
      }
    }
    let best = maximize ? -1e9 : 1e9;
    let a = a0;
    let b = b0;
    for (let i = 0; i < n; i++) {
      this.apply(mv[o + i]);
      const v = this.search(d + 1, a, b);
      this.restore(d);
      if (this.aborted) return 0;
      if (maximize) {
        if (v > best) best = v;
        if (best > a) a = best;
      } else {
        if (v < best) best = v;
        if (best < b) b = best;
      }
      if (a >= b) break;
    }
    const flag = best <= a0 ? 2 : best >= b0 ? 1 : 0;
    if (this.tt.size > 1_500_000) this.tt.clear();
    this.tt.set(key, ((best + 4000) << 2) | flag);
    return best;
  }
}

const BAND_CACHE = new Float64Array(15 * 14);
for (let t = 0; t <= 14; t++) {
  for (let r = 0; r <= 13; r++) {
    // expected swing with even odds on the remaining tricks
    let v = 0;
    let c = 1;
    let tot = 0;
    for (let k = 0; k <= r; k++) {
      const tt = Math.min(13, t + k);
      v += c * (TRICK_POINTS[tt] - TRICK_POINTS[13 - tt]);
      tot += c;
      c = (c * (r - k)) / (k + 1);
    }
    BAND_CACHE[t * 14 + r] = v / tot;
  }
}
const leafW = (): number => 0.5;
function expectedDiffP(t: number, r: number, p: number): number {
  let v = 0;
  let c = Math.pow(1 - p, r);
  for (let k = 0; k <= r; k++) {
    const tt = Math.min(13, t + k);
    v += c * (TRICK_POINTS[tt] - TRICK_POINTS[13 - tt]);
    c = (c * (r - k) * p) / ((k + 1) * (1 - p));
  }
  return v;
}
function bandValue(t: number, r: number): number {
  return BAND_CACHE[Math.min(14, t) * 14 + Math.max(0, Math.min(13, r))];
}

// ---------------------------------------------------------------- constraints from public history

interface Constraints {
  /** per suit: opponent cannot hold cards of that suit above this rank (0 = void) */
  maxRank: number[];
}

function inferConstraints(view: PlayerView, me: number): Constraints {
  const opp = 1 - me;
  const maxRank = [11, 11, 11];
  const T = view.trickNo;
  const played = view.played;
  const start = (view.dealer + 1) % 2;
  // forward / backward reachability over (leader, myWins) with unknown trump per trick
  const reach: boolean[][] = [];
  for (let k = 0; k <= T; k++) reach.push(new Array<boolean>(2 * 15).fill(false));
  reach[0][start * 15] = true;
  const trans: { from: number; to: number }[][] = [];
  for (let k = 0; k < T; k++) {
    trans.push([]);
    const a = played[2 * k];
    const b = played[2 * k + 1];
    if (!a || !b) return { maxRank };
    for (let ld = 0; ld < 2; ld++) {
      for (let wn = 0; wn <= k; wn++) {
        if (!reach[k][ld * 15 + wn]) continue;
        for (let t = 0; t < 3; t++) {
          const plays = [{ seat: ld, card: a }, { seat: 1 - ld, card: b }];
          const idx = trickWinner(plays, SUITS[t]).index;
          const winner = plays[idx].seat;
          const loser = 1 - winner;
          const loserCard = loser === ld ? a : b;
          const next = loserCard.rank === 1 ? loser : winner;
          const nw = wn + (winner === me ? 1 : 0);
          const to = next * 15 + nw;
          reach[k + 1][to] = true;
          trans[k].push({ from: ld * 15 + wn, to });
        }
      }
    }
  }
  const curLeader = view.trick ? view.trick.leader : view.turn;
  const good: boolean[][] = [];
  for (let k = 0; k <= T; k++) good.push(new Array<boolean>(30).fill(false));
  good[T][curLeader * 15 + view.seats[me].tricksWon] = true;
  for (let k = T - 1; k >= 0; k--) for (const tr of trans[k]) if (good[k + 1][tr.to]) good[k][tr.from] = true;
  let lastOpp5 = -1;
  const apply = (k: number, led: Card, fol: Card, oppFollowed: boolean): void => {
    if (!oppFollowed) return;
    if (k <= lastOpp5) return;
    if (fol.suit !== led.suit) maxRank[(SUITS as readonly string[]).indexOf(led.suit)] = 0;
    else if (led.rank === 11 && fol.rank !== 1) {
      const si = (SUITS as readonly string[]).indexOf(led.suit);
      maxRank[si] = Math.min(maxRank[si], fol.rank);
    }
  };
  // first find the last trick where the opponent may have played a 5 (it draws an unknown card)
  const leaders: number[][] = [];
  for (let k = 0; k < T; k++) {
    const ls: number[] = [];
    for (let ld = 0; ld < 2; ld++) for (let wn = 0; wn <= k; wn++) if (reach[k][ld * 15 + wn] && good[k][ld * 15 + wn] && !ls.includes(ld)) ls.push(ld);
    leaders.push(ls);
    const a = played[2 * k];
    const b = played[2 * k + 1];
    if ((a.rank === 5 && ls.includes(opp)) || (b.rank === 5 && ls.includes(me))) lastOpp5 = k;
  }
  if (view.trick) {
    for (const p of view.trick.plays) if (p.seat === opp && p.card.rank === 5) lastOpp5 = T;
  }
  for (let k = 0; k < T; k++) {
    const ls = leaders[k];
    if (ls.length > 0 && ls.every((l) => l === me)) apply(k, played[2 * k], played[2 * k + 1], true);
  }
  if (view.trick && view.trick.plays.length === 2 && view.trick.plays[1].seat === opp) {
    apply(T, view.trick.plays[0].card, view.trick.plays[1].card, true);
  }
  return { maxRank };
}

// ---------------------------------------------------------------- entry

interface Sampler {
  known: number[];
  forbidden: number[];
  free: number[];
  oppCount: number;
  pileSize: number;
}

function buildSampler(view: PlayerView, me: number): Sampler {
  const opp = 1 - me;
  const mask = new Uint8Array(33);
  for (const c of view.played) mask[cidx(c)] = 1;
  for (const c of view.seats[me].hand as Card[]) mask[cidx(c)] = 1;
  mask[cidx(view.decree)] = 1;
  const known: number[] = [];
  for (const c of view.seats[opp].known) {
    const i = cidx(c);
    if (!mask[i]) {
      mask[i] = 1;
      known.push(i);
    }
  }
  const oppCount = view.seats[opp].handCount;
  const pileSize = view.pileSize;
  const { maxRank } = inferConstraints(view, me);
  const forbidden: number[] = [];
  const free: number[] = [];
  for (let i = 0; i < 33; i++) {
    if (mask[i]) continue;
    if (rankOf(i) > maxRank[suitOf(i)]) forbidden.push(i);
    else free.push(i);
  }
  const total = forbidden.length + free.length;
  if (forbidden.length > pileSize || total !== oppCount - known.length + pileSize) {
    // inconsistent history (Mole draws etc.): fall back to no constraints
    const all = forbidden.concat(free);
    return { known, forbidden: [], free: all, oppCount, pileSize };
  }
  return { known, forbidden, free, oppCount, pileSize };
}

function deal(sm: Sampler, rng: () => number): { opp: number[]; pile: number[] } {
  const free = sm.free.slice();
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = free[i];
    free[i] = free[j];
    free[j] = t;
  }
  const needPile = sm.pileSize - sm.forbidden.length;
  const pile = sm.forbidden.concat(free.slice(0, Math.max(0, needPile)));
  // shuffle the pile order too
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = pile[i];
    pile[i] = pile[j];
    pile[j] = t;
  }
  const opp = sm.known.concat(free.slice(Math.max(0, needPile)));
  return { opp: opp.slice(0, sm.oppCount), pile };
}

function actionToMove(a: Action): number {
  if (a.type === "play") return cidx(a.card);
  if (a.type === "swap") return 64 + (a.card ? cidx(a.card) : 33);
  return 128 + cidx(a.card);
}

function loadRoot(sv: Solver, view: PlayerView, me: number, oppHand: number[], pile: number[]): void {
  const opp = 1 - me;
  sv.hm.fill(0);
  for (const c of view.seats[me].hand as Card[]) sv.hm[me * 3 + suitOf(cidx(c))] |= 1 << ((cidx(c)) % 11);
  for (const i of oppHand) sv.hm[opp * 3 + suitOf(i)] |= 1 << (i % 11);
  sv.dec = cidx(view.decree);
  sv.led = -1;
  sv.sec = -1;
  sv.leader = 0;
  if (view.trick && view.trick.plays.length > 0) {
    sv.led = cidx(view.trick.plays[0].card);
    sv.leader = view.trick.plays[0].seat;
    if (view.trick.plays.length > 1) sv.sec = cidx(view.trick.plays[1].card);
  }
  sv.turn = view.turn;
  sv.pend = view.pending ? (view.pending.kind === "swap" ? 1 : 2) : 0;
  sv.trickNo = view.trickNo;
  sv.w[0] = view.seats[0].tricksWon;
  sv.w[1] = view.seats[1].tricksWon;
  sv.sv[0] = view.seats[0].sevenPoints;
  sv.sv[1] = view.seats[1].sevenPoints;
  sv.pl = pile.length;
  for (let i = 0; i < pile.length; i++) sv.pile[i] = pile[i];
  sv.me = me;
  sv.totals = [view.seats[0].score, view.seats[1].score];
  sv.target = view.targetScore;
}

export function chooseInhumanAction(view: PlayerView, rng: () => number, opts: InhumanOptions = {}): Action {
  const me = view.viewer as number;
  const mine = view.seats[me].hand as Card[];
  const led = view.trick && view.trick.plays.length > 0 ? view.trick.plays[0].card : null;
  const actions = enumerateActions(mine, led, view.pending, me);
  if (actions.length === 0) throw new Error("bot has no legal action");
  if (actions.length === 1) return actions[0];
  const budget = opts.budgetMs ?? 2000;
  const maxTotal = opts.maxNodes ?? Math.round(budget * 3000);
  const start = nowMs();
  const sm = buildSampler(view, me);
  const sv = new Solver();
  const sums = new Array<number>(actions.length).fill(0);
  const moves = actions.map(actionToMove);
  const remaining = 13 - view.trickNo;
  if (remaining > exactTricks()) return rolloutChoice(view, me, actions, sm, rng, budget, opts);
  let samples = 0;
  let spent = 0;
  let fails = 0;
  // One exact solve of every action on a sampled deal; gives up when a single deal costs more than 1/8 of the budget.
  const sample = (): boolean => {
    const { opp, pile } = deal(sm, rng);
    loadRoot(sv, view, me, opp, pile);
    sv.tt.clear();
    sv.limit = 13;
    sv.aborted = false;
    sv.nodes = 0;
    sv.maxNodes = Math.max(2000, Math.min(maxTotal - spent, maxTotal / 8));
    sv.deadline = Math.min(start + budget, nowMs() + budget / 8);
    const vals: number[] = [];
    sv.save(MAX_FRAMES - 1); // every action starts from the same position
    for (let i = 0; i < moves.length; i++) {
      sv.apply(moves[i]);
      vals.push(sv.search(0, -1e6, 1e6));
      sv.restore(MAX_FRAMES - 1);
      if (sv.aborted) break;
    }
    spent += sv.nodes;
    if (sv.aborted) return false;
    for (let i = 0; i < vals.length; i++) sums[i] += vals[i];
    samples++;
    return true;
  };
  const cap = opts.maxSamples ?? 200;
  while (nowMs() - start < budget && spent < maxTotal && samples < cap) {
    if (!sample() && ++fails >= (samples === 0 ? 1 : 3)) break;
  }
  if (samples === 0) {
    // too deep to solve exactly in this budget: determinized rollouts with whatever is left
    const left = Math.max(5, budget - (nowMs() - start));
    return rolloutChoice(view, me, actions, sm, rng, left, { ...opts, maxNodes: Math.max(20000, maxTotal - spent) });
  }
  if (opts.stats) {
    opts.stats.samples = samples;
    opts.stats.depth = remaining;
    opts.stats.nodes = spent;
  }
  let best = 0;
  for (let i = 1; i < actions.length; i++) if (sums[i] > sums[best] + 1e-9) best = i;
  return actions[best];
}

/** Positions with at most this many tricks left are solved exactly (alpha-beta over sampled deals); earlier ones use many rollouts. */
const exactTricks = (): number => Number((globalThis as { __EX?: number }).__EX ?? 11);

/** Many determinized rollouts over deals consistent with everything public (voids, known cards, pile size), plus the normal-level estimate. */
function rolloutChoice(view: PlayerView, me: number, actions: Action[], sm: Sampler, rng: () => number, budget: number, opts: InhumanOptions): Action {
  const opp = 1 - me;
  const maxMoves = Math.round((opts.maxNodes ?? budget * 3000) / 10);
  const start = nowMs();
  const sums = new Array<number>(actions.length).fill(0);
  const maxSamples = opts.maxSamples ?? 100000;
  let moves = 0;
  let samples = 0;
  do {
    const { opp: oh, pile } = deal(sm, rng);
    const oppHand = sortHand(oh.map(cardOf));
    const pl = pile.map(cardOf);
    for (let a = 0; a < actions.length; a++) {
      const s = buildState(view, oppHand, pl);
      applyMut(s, me, actions[a], null);
      let guard = 0;
      while (s.phase === "play" && guard++ < 60) {
        applyMut(s, s.turn, fastAction(s), null);
        moves++;
      }
      const lr = s.lastRound;
      sums[a] += lr ? lr.scores[me] - lr.scores[opp] : 0;
    }
    samples++;
  } while (nowMs() - start < budget && moves < maxMoves && samples < maxSamples);
  const normal = scoreActions(ctxFromView(view), actions);
  let best = 0;
  let bestV = -Infinity;
  for (let a = 0; a < actions.length; a++) {
    const v = sums[a] / samples + 0.5 * normal[a];
    if (v > bestV) { bestV = v; best = a; }
  }
  if (opts.stats) { opts.stats.samples = samples; opts.stats.depth = 99; opts.stats.nodes = moves * 10; }
  return actions[best];
}
