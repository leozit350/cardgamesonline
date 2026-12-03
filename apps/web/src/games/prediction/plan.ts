import { ANIM_MS, type GameEvent, type PlayerView } from "@cgo/prediction-engine";
import type { Face } from "./anim";

/** A flight endpoint: a data-k key (resolved from the DOM when the group runs). */
export type Ref = string;
export interface SSeg { from: Ref; to: Ref; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** the displayed hand count of this seat steps one towards the real count when this flight lands (deal: up, bet/play: down) */
  lagSeat?: number;
  /** the displayed trick count of this seat rises by one when this flight lands */
  wlagSeat?: number;
}
export interface Group {
  fl: SFly[];
  /** hidden from the start of the update until the group ends (or the flight reveals them) */
  hide: string[];
  /** hidden only once this group starts */
  pre?: string[];
  wait?: number;
}
export interface Plan { groups: Group[]; /** displayed hand count = real count + lag: negative while cards are still being dealt, positive while cards are still leaving */ lag: number[]; /** tricks still being carried to each seat's pile */ wlag: number[] }

/** Turns an update's events into sequential groups of flights. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], _oldV: PlayerView | null, v: PlayerView): Plan {
  const groups: Group[] = [];
  const n = v.numPlayers;
  const lag = new Array(n).fill(0);
  const wlag = new Array(n).fill(0);
  const me = v.viewer;
  for (const e of events) {
    if (e.type === "roundStart") {
      const fl: SFly[] = [];
      const hide: string[] = [];
      const size = Math.max(...e.handSizes);
      const total = e.handSizes.reduce((a, b) => a + b, 0);
      const step = Math.min(55, 1500 / Math.max(1, total));
      let k = 0;
      for (let j = 0; j < size; j++) {
        for (let q = 0; q < n; q++) {
          const s = (e.dealer + 1 + q) % n;
          if (j >= e.handSizes[s]) continue;
          const delay = k++ * step;
          if (s === me && v.seats[s].hand && j < v.seats[s].hand!.length) {
            const key = `h:${s}:${j}`;
            hide.push(key);
            fl.push({ face: { c: v.seats[s].hand![j] }, segs: [{ from: "deck", to: key, dur: 330, delay, flip: "up", arc: 22 }], reveal: [key] });
          } else if (s !== me) {
            lag[s]--;
            fl.push({ face: { c: null }, lagSeat: s, segs: [{ from: "deck", to: `oh:${s}`, dur: 330, delay, arc: 22 }] });
          }
        }
      }
      groups.push({ fl, hide });
    } else if (e.type === "bet") {
      const cnt = e.count;
      if (e.seat === me && v.seats[e.seat].betCards) {
        const cards = v.seats[e.seat].betCards!;
        const hide = cards.map((_, i) => `bs:${i}`);
        groups.push({ hide, fl: cards.map((c, i) => ({ face: { c }, segs: [{ from: `bs:${i}`, to: `bs:${i}`, dur: 380, delay: i * 70, flip: "down" as const, arc: 14 }], reveal: [`bs:${i}`] })) });
      } else {
        lag[e.seat] += cnt;
        groups.push({ hide: [`bet:${e.seat}`], fl: Array.from({ length: cnt }, (_, i) => ({ face: { c: null }, lagSeat: e.seat, segs: [{ from: `oh:${e.seat}`, to: `bet:${e.seat}`, dur: 400, delay: i * 80, arc: 26 }], reveal: i === cnt - 1 ? [`bet:${e.seat}`] : undefined })) });
      }
    } else if (e.type === "reveal") {
      groups.push({ fl: [], hide: e.bets.map((b) => `bv:${b.seat}`), wait: ANIM_MS.reveal * 0.7 });
    } else if (e.type === "play") {
      const key = `tc:${e.seat}`;
      if (e.seat === me) groups.push({ hide: [key], fl: [{ face: { c: e.card }, segs: [{ from: `h:${e.seat}:${e.handIndex}`, to: `ts:${e.seat}`, dur: 380, arc: 30 }], reveal: [key] }] });
      else {
        lag[e.seat]++;
        groups.push({ hide: [key], fl: [{ face: { c: e.card }, lagSeat: e.seat, segs: [{ from: `oh:${e.seat}`, to: `ts:${e.seat}`, dur: 420, arc: 30, flip: "up" }], reveal: [key] }] });
      }
    } else if (e.type === "forfeit") {
      groups.push({ fl: [], hide: [], wait: ANIM_MS.forfeit });
    } else if (e.type === "trickEnd") {
      wlag[e.winner]++;
      groups.push({ fl: [], hide: [], wait: 650 });
      groups.push({
        fl: e.plays.map((p, i) => ({ face: { c: p.card }, wlagSeat: i === 0 ? e.winner : undefined, segs: [{ from: `ts:${p.seat}`, to: `tw:${e.winner}`, dur: 460, delay: i * 40, arc: 18 }] })),
        hide: [], pre: e.plays.map((p) => `tc:${p.seat}`),
      });
    } else if (e.type === "roundEnd") {
      groups.push({ fl: [], hide: [], wait: 250 });
    }
  }
  return { groups, lag, wlag };
}
