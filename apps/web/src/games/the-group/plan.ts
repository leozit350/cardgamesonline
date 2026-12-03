import type { Card, GameEvent, PlayerView, Play, TaskStatus } from "@cgo/the-group-engine";
import type { Face } from "./anim";

/** A flight endpoint: a data-k key of an element on the table. */
export type Ref = string;
export interface SSeg { from: Ref; to: Ref; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** that seat's shown hand count rises by one when this flight lands */
  lagSeat?: number;
  /** that seat's shown tricks-won count rises by one when this flight lands */
  wonSeat?: number;
}
export interface Group {
  fl: SFly[];
  /** keys hidden from the start of the group until it ends */
  hide: string[];
  /** pause before the flights start */
  pre?: number;
  /** pause after the flights */
  wait?: number;
  /** a card joins the trick area at the start of the group (its slot stays hidden until it lands) */
  boardAdd?: Play;
  /** the trick area is emptied when the group ends */
  boardClear?: boolean;
  /** task status changes revealed at the start of the group */
  tasks?: { index: number; status: TaskStatus }[];
  text?: string;
}
export interface Plan {
  groups: Group[];
  /** cards still travelling to a hand pile at the start of the update, per seat */
  lag: number[];
  /** trick piles still waiting for a sweep, per seat */
  wonLag: number[];
  /** tasks whose done/failed status is held back until their group */
  pending: number[];
}

export const DEAL_STEP = 24;

/** Turns an update's events into sequential groups of flights. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], oldV: PlayerView | null, v: PlayerView): Plan {
  const groups: Group[] = [];
  const n = v.numPlayers;
  const lag = Array.from({ length: n }, () => 0);
  const wonLag = Array.from({ length: n }, () => 0);
  const pending: number[] = [];
  const bottom = v.viewer ?? 0;
  const handOf = (s: number) => v.seats[s].hand;
  const back: Face = { t: "card", c: null };
  for (const e of events) {
    if (e.type === "missionStart") {
      const fl: SFly[] = [];
      const hide: string[] = [];
      let k = 0;
      const maxH = Math.max(...e.handSizes);
      for (let i = 0; i < maxH; i++) {
        for (let j = 0; j < n; j++) {
          const s = (e.captain + j) % n;
          if (i >= e.handSizes[s]) continue;
          if (s === bottom) {
            const key = `h:${s}:${i}`;
            const c = handOf(s) ? handOf(s)![i] : null;
            hide.push(key);
            fl.push({ face: { t: "card", c }, segs: [{ from: "deck", to: key, dur: 380, delay: k++ * DEAL_STEP, flip: c ? "up" : undefined, arc: 22 }], reveal: [key] });
          } else {
            lag[s]++;
            fl.push({ face: back, lagSeat: s, segs: [{ from: "deck", to: `hp:${s}`, dur: 340, delay: k++ * DEAL_STEP, arc: 16 }] });
          }
        }
      }
      const t0 = Math.max(0, k * DEAL_STEP - 300);
      v.tasks.forEach((t, i) => {
        const key = `o:${i}`;
        hide.push(key);
        fl.push({ face: { t: "task", id: t.id, order: t.order, n }, segs: [{ from: "deck", to: key, dur: 380, delay: t0 + i * 32, arc: 24 }], reveal: [key] });
      });
      groups.push({ fl, hide });
    } else if (e.type === "taskTaken") {
      const owned = v.tasks.map((t, i) => ({ t, i })).filter((x) => x.t.owner === e.seat);
      const j = owned.findIndex((x) => x.i === e.taskIndex);
      const dest = `tk:${e.seat}:${Math.max(0, j)}`;
      const t = v.tasks[e.taskIndex];
      groups.push({ hide: [dest], fl: [{ face: { t: "task", id: t.id, order: t.order, n }, segs: [{ from: `o:${e.taskIndex}`, to: dest, dur: 440, arc: 30 }], reveal: [dest] }] });
    } else if (e.type === "signalDone" && v.signal) {
      const fl: SFly[] = [];
      const hide: string[] = [];
      const step = v.signal.direction === "right" ? n - 1 : 1;
      for (let s = 0; s < n; s++) {
        const nx = (s + step) % n;
        if (s === bottom && v.viewer !== null && oldV && handOf(s)) {
          const old = oldV.seats[s].hand ?? [];
          const sent: Card | null = v.signal.sent;
          const idx = sent ? old.findIndex((c) => c.id === sent.id) : -1;
          fl.push({ face: { t: "card", c: sent }, segs: [{ from: idx >= 0 ? `h:${s}:${idx}` : `hp:${s}`, to: `hp:${nx}`, dur: 560, arc: 30, flip: "down" }] });
        } else if (nx === bottom && v.viewer !== null && handOf(nx) && v.signal.received) {
          const rc = v.signal.received;
          const idx = handOf(nx)!.findIndex((c) => c.id === rc.id);
          const key = `h:${nx}:${idx}`;
          hide.push(key);
          fl.push({ face: { t: "card", c: rc }, segs: [{ from: `hp:${s}`, to: key, dur: 560, arc: 30, flip: "up", delay: 120 }], reveal: [key] });
        } else {
          fl.push({ face: back, segs: [{ from: `hp:${s}`, to: `hp:${nx}`, dur: 560, arc: 24 }] });
        }
      }
      groups.push({ fl, hide, text: `Everyone passed a card to the ${v.signal.direction ?? "left"}` });
    } else if (e.type === "communicate") {
      const hand = handOf(e.seat);
      const idx = hand ? hand.findIndex((c) => c.id === e.card.id) : -1;
      const own = e.seat === bottom && idx >= 0;
      groups.push({ hide: [`cm:${e.seat}`], fl: [{ face: { t: "card", c: e.card }, segs: [{ from: own ? `h:${e.seat}:${idx}` : `hp:${e.seat}`, to: `cm:${e.seat}`, dur: 640, arc: 34, flip: own ? undefined : "up" }], reveal: [`cm:${e.seat}`] }] });
    } else if (e.type === "play") {
      const own = e.seat === bottom;
      groups.push({
        hide: [`t:${e.seat}`], boardAdd: { seat: e.seat, card: e.card },
        fl: [{ face: { t: "card", c: e.card }, segs: [{ from: own ? `h:${e.seat}:${e.handIndex}` : `hp:${e.seat}`, to: `t:${e.seat}`, dur: 420, arc: 26, flip: own && handOf(e.seat) ? undefined : "up" }], reveal: [`t:${e.seat}`] }],
      });
    } else if (e.type === "trickWon") {
      wonLag[e.winner]++;
      const last = e.plays.length - 1;
      groups.push({
        pre: 420, boardClear: true, hide: e.plays.map((p) => `t:${p.seat}`),
        fl: e.plays.map((p, i) => ({ face: { t: "card", c: p.card } as Face, wonSeat: i === last ? e.winner : undefined, segs: [{ from: `t:${p.seat}`, to: `won:${e.winner}`, dur: 520, delay: i * 55, arc: 16 }] })),
      });
    } else if (e.type === "taskDone" || e.type === "taskFailed") {
      pending.push(e.taskIndex);
      groups.push({ fl: [], hide: [], wait: 720, tasks: [{ index: e.taskIndex, status: e.type === "taskDone" ? "done" : "failed" }] });
    } else if (e.type === "missionEnd") {
      groups.push({ fl: [], hide: [], wait: 450 });
    }
  }
  return { groups, lag, wonLag, pending };
}
