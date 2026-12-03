import { ANIM_MS, type GameEvent, type PlayerView } from "@cgo/beetle-craps-engine";
import type { Face } from "./anim";

/** A flight endpoint: a data-k key (resolved from the DOM when the group runs).
 *  Keys: deck, transit (the card slot in the middle), tc (the middle card element), h:SEAT:i (my hand), oh:SEAT (a seat's hand count), rk:SEAT:KIND (a face-up row token). */
export type Ref = string;
export interface SSeg { from: Ref; to: Ref; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** the displayed hand count of this seat steps one towards the real count when this flight lands (deal: up, offer: down) */
  lagSeat?: number;
}
export interface Group {
  fl: SFly[];
  /** hidden from the start of the update until the group ends (or the flight reveals them) */
  hide: string[];
  /** hidden only once this group starts */
  pre?: string[];
  wait?: number;
}
export interface Plan { groups: Group[]; /** displayed hand count = real count + lag */ lag: number[] }

/** The kind that left my hand between two views (my own offer). */
function removedKind(oldV: PlayerView | null, v: PlayerView): number | null {
  const me = v.viewer;
  if (me === null || !oldV) return null;
  const a = oldV.seats[me].hand ?? [], b = (v.seats[me].hand ?? []).slice();
  for (const c of a) {
    const i = b.indexOf(c);
    if (i < 0) return c;
    b.splice(i, 1);
  }
  return null;
}

/** Turns an update's events into sequential groups of flights. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], oldV: PlayerView | null, v: PlayerView): Plan {
  const groups: Group[] = [];
  const n = v.numPlayers;
  const lag = new Array(n).fill(0);
  const me = v.viewer;
  for (const e of events) {
    if (e.type === "start") {
      const fl: SFly[] = [];
      const hide: string[] = [];
      const size = Math.max(...e.handSizes);
      const total = e.handSizes.reduce((a, b) => a + b, 0);
      const step = Math.min(40, 1400 / Math.max(1, total));
      let k = 0;
      for (let j = 0; j < size; j++) {
        for (let q = 0; q < n; q++) {
          const s = (e.first + q) % n;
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
    } else if (e.type === "offer") {
      if (e.from === me) {
        const c = removedKind(oldV, v);
        groups.push({ hide: ["tc"], fl: [{ face: { c }, segs: [{ from: "transit", to: "transit", dur: 420, flip: c === null ? undefined : "down" }], reveal: ["tc"] }] });
      } else {
        lag[e.from]++;
        groups.push({ hide: ["tc"], fl: [{ face: { c: null }, lagSeat: e.from, segs: [{ from: `oh:${e.from}`, to: "transit", dur: 460, arc: 30 }], reveal: ["tc"] }] });
      }
    } else if (e.type === "peek") {
      if (e.seat === me && v.transit?.card !== null && v.transit?.card !== undefined) {
        groups.push({ hide: ["tc"], fl: [{ face: { c: v.transit.card }, segs: [{ from: "transit", to: "transit", dur: 420, flip: "up" }], reveal: ["tc"] }] });
      } else groups.push({ fl: [], hide: [], wait: ANIM_MS.peek * 0.8 });
    } else if (e.type === "pass") {
      const known = e.from === me ? oldV?.transit?.card ?? null : null;
      groups.push({ hide: [], pre: [], fl: [{ face: { c: known }, segs: [{ from: "transit", to: `oh:${e.to}`, dur: 330, arc: 20, flip: known === null ? undefined : "down" }] }] });
      groups.push({ hide: ["tc"], fl: [{ face: { c: null }, segs: [{ from: `oh:${e.to}`, to: "transit", dur: 330, arc: 20 }], reveal: ["tc"] }] });
    } else if (e.type === "reveal") {
      groups.push({ hide: ["tc"], fl: [{ face: { c: e.card }, segs: [{ from: "transit", to: "transit", dur: 600, flip: "up" }], reveal: ["tc"] }] });
      groups.push({ fl: [], hide: [], wait: 1100 });
      const key = `rk:${e.taker}:${e.card}`;
      groups.push({ pre: ["tc"], hide: [key], fl: [{ face: { c: e.card }, segs: [{ from: "transit", to: key, dur: 620, arc: 34 }], reveal: [key] }] });
    } else if (e.type === "gameOver") {
      groups.push({ fl: [], hide: [], wait: ANIM_MS.gameOver });
    }
  }
  return { groups, lag };
}
