import type { GameEvent, PlayerView } from "@cgo/bazaar-run-engine";
import type { Face } from "./anim";

/** A flight endpoint: a data-k key, a literal rect, or the centre of one element drawn at another element's size. */
export type Ref = string | { center: string; like: string };
export interface SSeg { from: Ref; to: Ref; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** the herd of this seat counts one more camel when this flight lands */
  lagSeat?: number;
}
export interface Group { fl: SFly[]; hide: string[]; wait?: number; /** the token stacks / bonus piles keep showing their pre-sale contents until this group starts */ release?: boolean }
export interface Plan { groups: Group[]; /** camels still travelling to a herd at the start of the update, per seat */ lag: number[] }

const SELL_CARD = 430, TAKE = 380;

/** Turns an update's events into sequential groups of flights. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], oldV: PlayerView | null, v: PlayerView): Plan {
  const groups: Group[] = [];
  const lag = [0, 0];
  const me = v.viewer;
  for (const e of events) {
    if (e.type === "roundStart") {
      const fl: SFly[] = [];
      const hide: string[] = [];
      let n = 0;
      const step = 58;
      e.market.forEach((c, i) => {
        if (c !== "camel") return;
        hide.push(`m:${i}`);
        fl.push({ face: { t: "card", c }, segs: [{ from: "deck", to: `m:${i}`, dur: 340, delay: n++ * step, flip: "up", arc: 30 }], reveal: [`m:${i}`] });
      });
      const sizeKey = (s: number) => (v.seats[s].handCount > 0 ? `h:${s}:0` : "m:0");
      for (let j = 0; j < 5; j++) {
        for (let k = 0; k < 2; k++) {
          const s = (e.startSeat + k) % 2;
          const sv = v.seats[s];
          if (j < sv.handCount) {
            const key = `h:${s}:${j}`;
            hide.push(key);
            const c = sv.hand ? sv.hand[j] : null;
            fl.push({ face: { t: "card", c }, segs: [{ from: "deck", to: key, dur: 340, delay: n++ * step, flip: c !== null ? "up" : undefined, arc: 20 }], reveal: [key] });
          } else if (j < sv.handCount + sv.camels) {
            lag[s]++;
            fl.push({ face: { t: "card", c: "camel" }, lagSeat: s, segs: [
              { from: "deck", to: { center: `hand:${s}`, like: sizeKey(s) }, dur: 300, delay: n++ * step, arc: 20 },
              { from: { center: `hand:${s}`, like: sizeKey(s) }, to: `herd:${s}`, dur: 340, delay: 140, flip: "up", arc: 16 },
            ] });
          }
        }
      }
      e.market.forEach((c, i) => {
        if (c === "camel") return;
        hide.push(`m:${i}`);
        fl.push({ face: { t: "card", c }, segs: [{ from: "deck", to: `m:${i}`, dur: 340, delay: n++ * step, flip: "up", arc: 30 }], reveal: [`m:${i}`] });
      });
      groups.push({ fl, hide });
    } else if (e.type === "takeGood") {
      const sv = v.seats[e.seat];
      const known = !!sv.hand;
      const idx = known ? sv.hand!.lastIndexOf(e.good) : sv.handCount - 1;
      const dest = `h:${e.seat}:${idx}`;
      groups.push({ hide: [`m:${e.index}`, dest], fl: [{ face: { t: "card", c: e.good }, segs: [{ from: `m:${e.index}`, to: dest, dur: TAKE, arc: 36, flip: known ? undefined : "down" }], reveal: [dest] }] });
    } else if (e.type === "takeCamels") {
      lag[e.seat] += e.count;
      const hide = e.indices.map((i) => `m:${i}`);
      groups.push({ hide, fl: e.indices.map((i, j) => ({ face: { t: "card", c: "camel" } as Face, lagSeat: e.seat, segs: [{ from: `m:${i}`, to: `herd:${e.seat}`, dur: 430, delay: j * 70, arc: 36 }] })) });
    } else if (e.type === "exchange") {
      const sv = v.seats[e.seat];
      const known = !!sv.hand;
      const k = e.take.length;
      const need: Record<string, number> = {};
      for (const g of e.taken) need[g] = (need[g] ?? 0) + 1;
      const assigned: Record<string, number[]> = {};
      if (known) {
        for (let i = sv.hand!.length - 1; i >= 0; i--) {
          const g = sv.hand![i];
          if (need[g] > 0) { need[g]--; (assigned[g] ??= []).push(i); }
        }
      }
      const fl: SFly[] = [];
      const hide: string[] = [];
      for (let j = 0; j < k; j++) {
        const dest = known ? `h:${e.seat}:${assigned[e.taken[j]].shift()}` : `h:${e.seat}:${sv.handCount - k + j}`;
        hide.push(dest, `m:${e.take[j]}`);
        fl.push({ face: { t: "card", c: e.taken[j] }, segs: [{ from: `m:${e.take[j]}`, to: dest, dur: 640, delay: j * 70, arc: 30, flip: known ? undefined : "down" }], reveal: [dest] });
        const src = j < e.giveHand.length ? `h:${e.seat}:${e.giveHand[j]}` : `herd:${e.seat}`;
        const c = j < e.giveHand.length ? e.gave[j] : "camel";
        fl.push({ face: { t: "card", c }, segs: [{ from: src, to: `m:${e.take[j]}`, dur: 640, delay: j * 70, arc: -30, flip: j < e.giveHand.length && !known ? "up" : undefined }], reveal: [`m:${e.take[j]}`] });
      }
      groups.push({ fl, hide });
    } else if (e.type === "sell") {
      const sv = v.seats[e.seat];
      const known = !!sv.hand;
      groups.push({ hide: [], fl: e.handIndices.map((hi, j) => ({ face: { t: "card", c: e.good } as Face, segs: [{ from: `h:${e.seat}:${hi}`, to: "discard", dur: SELL_CARD, delay: j * 45, arc: 30, flip: known ? undefined : ("up" as const) }] })) });
      const oldLen = oldV ? oldV.seats[e.seat].goodsTokens[e.good].length : Math.max(0, sv.goodsTokens[e.good].length - e.tokens.length);
      const fl: SFly[] = [];
      const hide: string[] = [];
      e.tokens.forEach((t, j) => {
        const dest = `tc:${e.seat}:${e.good}:${oldLen + j}`;
        hide.push(dest);
        fl.push({ face: { t: "coin", v: t, g: e.good }, segs: [{ from: `coin:${e.good}:0`, to: dest, dur: 380, delay: j * 80, arc: 30 }], reveal: [dest] });
      });
      if (e.bonusTier !== null) {
        const bt = sv.bonusTokens;
        const idx = bt ? bt.length - 1 : [3, 4, 5].filter((t) => t <= e.bonusTier!).reduce((a, t) => a + sv.bonusCounts[t as 3 | 4 | 5], 0) - 1;
        const dest = `bn:${e.seat}:${idx}`;
        hide.push(dest);
        fl.push({ face: { t: "bonus", tier: e.bonusTier, v: bt && me === e.seat ? bt[bt.length - 1].value : null }, segs: [{ from: `bs:${e.bonusTier}`, to: dest, dur: 420, delay: e.tokens.length * 80 + 60, arc: 30 }], reveal: [dest] });
      }
      if (fl.length) groups.push({ fl, hide, release: true });
    } else if (e.type === "refill") {
      const hide = e.slots.map((s) => `m:${s}`);
      groups.push({ hide, fl: e.slots.map((s, j) => ({ face: { t: "card", c: e.cards[j] } as Face, segs: [{ from: "deck", to: `m:${s}`, dur: 330, delay: j * 110, flip: "up" as const, arc: 24 }], reveal: [`m:${s}`] })) });
    } else if (e.type === "roundEnd") {
      groups.push({ fl: [], hide: [], wait: 250 });
    }
  }
  return { groups, lag };
}
