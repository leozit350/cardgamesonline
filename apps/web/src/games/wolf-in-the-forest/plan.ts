import { same, type Card, type GameEvent, type PlayerView, type TrickPlay } from "@cgo/wolf-in-the-forest-engine";
import type { Face } from "./anim";

/** DOM keys (data-k): deck, decree, trick:0/1, won:SEAT, c:SEAT:ID (own/visible hand card), k:SEAT:ID (publicly known card in a hidden hand), o:SEAT:J (hidden card back). */
export const cid = (c: Card): string => `${c.suit}${c.rank}`;
export const cKey = (seat: number, c: Card): string => `c:${seat}:${cid(c)}`;
export const kKey = (seat: number, c: Card): string => `k:${seat}:${cid(c)}`;
export const oKey = (seat: number, j: number): string => `o:${seat}:${j}`;

export interface SSeg { from: string; to: string; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** the trick count of this seat counts one more when this flight lands */
  lagSeat?: number;
}
export interface Group { fl: SFly[]; hide: string[]; /** hidden when the group starts */ hideLate?: string[]; wait?: number }
export interface Plan { groups: Group[]; /** tricks still travelling to a pile at the start of the update, per seat */ lag: number[]; /** trick cards that stay on the table until collected */ hold: TrickPlay[] | null }

const PLAY = 420, DEAL = 300;

const hiddenBacks = (v: PlayerView, seat: number): number => v.seats[seat].handCount - v.seats[seat].known.length;

/** Source key of a card leaving a hand (own visible hand, a known card, or a face-down card). */
function leaving(oldV: PlayerView, seat: number, c: Card): { key: string; faceDown: boolean } {
  const sv = oldV.seats[seat];
  if (sv.hand) return { key: cKey(seat, c), faceDown: false };
  if (sv.known.some((k) => same(k, c))) return { key: kKey(seat, c), faceDown: false };
  return { key: oKey(seat, Math.max(0, Math.floor((hiddenBacks(oldV, seat) - 1) / 2))), faceDown: true };
}

/** Turns an update's events into sequential groups of flights. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], oldV: PlayerView | null, v: PlayerView): Plan {
  const groups: Group[] = [];
  const lag = [0, 0];
  let hold: TrickPlay[] | null = null;
  let slot = oldV?.trick ? oldV.trick.plays.length : 0;
  for (const e of events) {
    if (e.type === "roundStart") {
      const fl: SFly[] = [];
      const hide: string[] = ["decree"];
      let n = 0;
      for (let j = 0; j < 13; j++) {
        for (let k = 0; k < 2; k++) {
          const s = (e.leader + k) % 2;
          const sv = v.seats[s];
          const known = sv.known.length;
          const hidden = j < sv.handCount - known;
          const c = sv.hand ? sv.hand[j] : null;
          const key = sv.hand ? cKey(s, sv.hand[j]) : hidden ? oKey(s, j) : kKey(s, sv.known[j - (sv.handCount - known)]);
          hide.push(key);
          fl.push({ face: { c }, segs: [{ from: "deck", to: key, dur: DEAL, delay: n++ * 42, flip: c !== null ? "up" : undefined, arc: 20 }], reveal: [key] });
        }
      }
      fl.push({ face: { c: e.decree }, segs: [{ from: "deck", to: "decree", dur: 380, delay: n * 42 + 60, flip: "up", arc: 24 }], reveal: ["decree"] });
      groups.push({ fl, hide });
    } else if (e.type === "play") {
      if (!oldV) { slot++; continue; }
      const src = leaving(oldV, e.seat, e.card);
      const dest = `trick:${slot}`;
      slot++;
      groups.push({ hide: [dest], fl: [{ face: { c: e.card }, segs: [{ from: src.key, to: dest, dur: PLAY, arc: 30, flip: src.faceDown ? "up" : undefined }], reveal: [dest] }] });
    } else if (e.type === "swap") {
      if (!oldV || !e.put || !e.took) continue;
      const src = leaving(oldV, e.seat, e.put);
      const sv = v.seats[e.seat];
      const destTook = sv.hand ? cKey(e.seat, e.took) : kKey(e.seat, e.took);
      groups.push({
        hide: ["decree", destTook],
        fl: [
          { face: { c: e.put }, segs: [{ from: src.key, to: "decree", dur: 620, arc: 30, flip: src.faceDown ? "up" : undefined }], reveal: ["decree"] },
          { face: { c: e.took }, segs: [{ from: "decree", to: destTook, dur: 620, arc: -26 }], reveal: [destTook] },
        ],
      });
    } else if (e.type === "draw") {
      if (!oldV) continue;
      const sv = v.seats[e.seat];
      if (sv.hand && oldV.seats[e.seat].hand) {
        const old = oldV.seats[e.seat].hand!;
        const drawn = sv.hand.find((c) => !old.some((o) => same(o, c)));
        if (!drawn) continue;
        const key = cKey(e.seat, drawn);
        groups.push({ hide: [key], fl: [{ face: { c: drawn }, segs: [{ from: "deck", to: key, dur: 480, arc: 28, flip: "up" }], reveal: [key] }] });
      } else {
        const key = oKey(e.seat, Math.max(0, hiddenBacks(v, e.seat) - 1));
        groups.push({ hide: [key], fl: [{ face: { c: null }, segs: [{ from: "deck", to: key, dur: 480, arc: 28 }], reveal: [key] }] });
      }
    } else if (e.type === "bury") {
      if (!oldV) continue;
      const sv = v.seats[e.seat];
      if (sv.hand && oldV.seats[e.seat].hand) {
        const gone = oldV.seats[e.seat].hand!.find((c) => !sv.hand!.some((o) => same(o, c)));
        if (!gone) continue;
        groups.push({ hide: [], fl: [{ face: { c: gone }, segs: [{ from: cKey(e.seat, gone), to: "deck", dur: 480, arc: 24, flip: "down" }] }] });
      } else {
        const key = oKey(e.seat, Math.max(0, Math.floor((hiddenBacks(oldV, e.seat) - 1) / 2)));
        groups.push({ hide: [], fl: [{ face: { c: null }, segs: [{ from: key, to: "deck", dur: 480, arc: 24 }] }] });
      }
    } else if (e.type === "trickEnd") {
      hold = e.plays;
      slot = 0;
      lag[e.winner]++;
      groups.push({ fl: [], hide: [], wait: 620 });
      groups.push({
        hide: [],
        hideLate: ["trick:0", "trick:1"],
        fl: e.plays.map((p, i) => ({ face: { c: p.card }, lagSeat: i === 0 ? e.winner : undefined, segs: [{ from: `trick:${i}`, to: `won:${e.winner}`, dur: 460, delay: i * 70, arc: 18, flip: "down" as const }] })),
      });
    } else if (e.type === "roundEnd") {
      groups.push({ fl: [], hide: [], wait: 250 });
    }
  }
  return { groups, lag, hold };
}
