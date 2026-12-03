import { ACTIONS, ANIM_MS, ROLE_NAMES, type ActionKind, type GameEvent, type PlayerView } from "@cgo/insurrection-engine";
import type { Face } from "./anim";

/** A flight endpoint: a data-k key (resolved from the DOM when the group runs). */
export type Ref = string;
export interface SSeg { from: Ref; to: Ref; dur: number; delay?: number; arc?: number; flip?: "up" | "down" }
export interface SFly {
  face: Face;
  segs: SSeg[];
  /** keys revealed as soon as this flight lands */
  reveal?: string[];
  /** coin counts that rise when this flight lands (displayed = real - lag) */
  land?: { seat: number; amt: number };
}

export type LineKind = "act" | "challenge" | "good" | "bad" | "info";
export type Fx =
  | { t: "line"; text: string; kind: LineKind }
  | { t: "fresh" }
  | { t: "claim"; seat: number; role: number | null; st: "claimed" | "proved" | "caught" }
  | { t: "lag"; seat: number; amt: number }
  | { t: "flash"; seat: number; cls: string };

export interface Group {
  fl: SFly[];
  fx: Fx[];
  /** hidden from the start of the update until the group ends (or the flight reveals them) */
  hide: string[];
  wait?: number;
}
export interface Plan { groups: Group[]; /** displayed coins = real coins - lag */ lag: number[] }

export type NameOf = (seat: number, you?: boolean) => string;

const ACTION_NAME: Record<ActionKind, string> = { income: "Income", aid: "Foreign Aid", overthrow: "Overthrow", tax: "Tax", assassinate: "Assassinate", steal: "Steal", exchange: "Exchange" };
export const actionName = (k: ActionKind): string => ACTION_NAME[k];

/** The timeline sentence for an event, or null. */
export function describe(e: GameEvent, nameOf: NameOf, me: number | null): { text: string; kind: LineKind } | null {
  const n = (s: number) => nameOf(s);
  const v = (s: number, a: string, b: string) => (s === me ? a : b);
  switch (e.type) {
    case "action": {
      const role = e.claim !== null ? `, claiming the ${ROLE_NAMES[e.claim]}` : "";
      const tgt = e.target !== null ? ` ${nameOf(e.target)}` : "";
      switch (e.kind) {
        case "income": return { text: `${n(e.seat)} ${v(e.seat, "take", "takes")} Income (+1)`, kind: "act" };
        case "aid": return { text: `${n(e.seat)} ${v(e.seat, "ask", "asks")} for Foreign Aid (+2)`, kind: "act" };
        case "overthrow": return { text: `${n(e.seat)} ${v(e.seat, "pay", "pays")} ${e.cost} to overthrow${tgt}`, kind: "act" };
        case "tax": return { text: `${n(e.seat)} ${v(e.seat, "collect", "collects")} Tax (+3)${role}`, kind: "act" };
        case "assassinate": return { text: `${n(e.seat)} ${v(e.seat, "pay", "pays")} ${e.cost} to assassinate${tgt}${role}`, kind: "act" };
        case "steal": return { text: `${n(e.seat)} ${v(e.seat, "steal", "steals")} from${tgt}${role}`, kind: "act" };
        case "exchange": return { text: `${n(e.seat)} ${v(e.seat, "exchange", "exchanges")} cards${role}`, kind: "act" };
      }
      return null;
    }
    case "challenge": return { text: `${n(e.challenger)} ${v(e.challenger, "challenge", "challenges")} ${nameOf(e.claimer)}'s ${ROLE_NAMES[e.role]}!`, kind: "challenge" };
    case "proven": return { text: `${n(e.seat)} ${v(e.seat, "show", "shows")} the ${ROLE_NAMES[e.role]}: the claim was true. It is shuffled back and replaced.`, kind: "good" };
    case "failed": return { text: `${n(e.seat)} ${v(e.seat, "have", "has")} no ${ROLE_NAMES[e.role]}: caught bluffing!`, kind: "bad" };
    case "block": return { text: `${n(e.seat)} ${v(e.seat, "block", "blocks")} as the ${ROLE_NAMES[e.role]}`, kind: "challenge" };
    case "allowed": return { text: e.stage === "challengeAction" ? "Nobody challenges" : e.stage === "block" ? "Nobody blocks" : "Nobody challenges the block", kind: "info" };
    case "fail": return { text: `${ACTION_NAME[e.kind]} ${e.reason === "blocked" ? "is blocked" : "fails"}`, kind: "bad" };
    case "coins":
      if (e.delta > 0 && e.other !== null) return { text: `${n(e.seat)} ${v(e.seat, "take", "takes")} ${e.delta} from ${nameOf(e.other)}`, kind: "info" };
      if (e.delta > 0) return { text: `${n(e.seat)} ${v(e.seat, "get", "gets")} ${e.delta} coin${e.delta === 1 ? "" : "s"}`, kind: "info" };
      return null;
    case "lose": return { text: `${n(e.seat)} ${v(e.seat, "lose", "loses")} the ${ROLE_NAMES[e.role]}`, kind: "bad" };
    case "eliminated": return { text: `${n(e.seat)} ${v(e.seat, "are", "is")} out of the game!`, kind: "bad" };
    case "exchangeDraw": return { text: `${n(e.seat)} ${v(e.seat, "draw", "draws")} 2 cards from the court`, kind: "info" };
    case "exchangeDone": return { text: `${n(e.seat)} ${v(e.seat, "return", "returns")} 2 cards to the court`, kind: "info" };
    case "gameOver": return { text: `${nameOf(e.winner)} ${v(e.winner, "win", "wins")}!`, kind: "good" };
    default: return null;
  }
}

/** Turns an update's events into sequential groups of flights and effects. Pure: positions are resolved later, from the DOM. */
export function buildPlan(events: GameEvent[], oldV: PlayerView | null, v: PlayerView, nameOf: NameOf): Plan {
  const groups: Group[] = [];
  const n = v.numPlayers;
  const lag = new Array(n).fill(0);
  const me = v.viewer;
  // Simulated slot layout (lost cards first, then live ones) as the events play out.
  const rev = new Array(n).fill(0);
  const hand: number[][] = new Array(n).fill(null).map(() => []);
  if (oldV) {
    oldV.seats.forEach((s, i) => { rev[i] = s.revealed.length; if (s.hand) hand[i] = s.hand.slice(); });
  }
  const finalHand = me !== null ? v.seats[me].hand ?? [] : [];
  const one = (e: GameEvent, g: Partial<Group> = {}): Group => {
    const d = describe(e, nameOf, me);
    const grp: Group = { fl: g.fl ?? [], hide: g.hide ?? [], wait: g.wait, fx: [...(d ? [{ t: "line" as const, text: d.text, kind: d.kind }] : []), ...(g.fx ?? [])] };
    return grp;
  };
  const coinFlights = (from: string, to: string, amt: number, landSeat: number | null): SFly[] => {
    const cnt = Math.max(1, Math.min(amt, 4));
    return Array.from({ length: cnt }, (_, i) => {
      const share = Math.floor(amt / cnt) + (i < amt % cnt ? 1 : 0);
      return { face: { coin: true } as Face, segs: [{ from, to, dur: 430, delay: i * 90, arc: 24 }], land: landSeat !== null ? { seat: landSeat, amt: share } : undefined };
    });
  };

  for (const e of events) {
    switch (e.type) {
      case "start": {
        const fl: SFly[] = [];
        const hide: string[] = [];
        const step = Math.min(120, 1300 / (n * 2));
        let k = 0;
        for (let j = 0; j < e.influence; j++) {
          for (let q = 0; q < n; q++) {
            const s = (e.first + q) % n;
            const key = `cs:${s}:${j}`;
            hide.push(key);
            const face = s === me ? { r: v.seats[s].hand?.[j] ?? null } : { r: null };
            fl.push({ face, segs: [{ from: "deck", to: key, dur: 360, delay: k++ * step, flip: s === me && face.r !== null ? "up" : undefined, arc: 22 }], reveal: [key] });
          }
        }
        groups.push({ fl, fx: [{ t: "fresh" }], hide });
        break;
      }
      case "turn":
        groups.push({ fl: [], fx: [{ t: "fresh" }], hide: [], wait: 120 });
        break;
      case "action": {
        groups.push(one(e, { fx: [{ t: "claim", seat: e.seat, role: e.claim, st: "claimed" }], wait: ANIM_MS.action * 0.7 }));
        break;
      }
      case "coins": {
        if (e.delta > 0) {
          lag[e.seat] += e.delta;
          const fx: Fx[] = [];
          if (e.other !== null) { lag[e.other] -= e.delta; fx.push({ t: "lag", seat: e.other, amt: e.delta }); }
          groups.push(one(e, { fl: coinFlights(e.other !== null ? `coin:${e.other}` : "treasury", `coin:${e.seat}`, e.delta, e.seat), fx }));
        } else {
          lag[e.seat] += e.delta; // display stays higher until the coins leave
          groups.push(one(e, { fl: coinFlights(`coin:${e.seat}`, "treasury", -e.delta, null), fx: [{ t: "lag", seat: e.seat, amt: -e.delta }] }));
        }
        break;
      }
      case "challenge":
        groups.push(one(e, { fx: [{ t: "flash", seat: e.claimer, cls: "hot" }, { t: "flash", seat: e.challenger, cls: "hot" }], wait: ANIM_MS.challenge * 0.8 }));
        break;
      case "proven": {
        const s = e.seat;
        let idx = rev[s];
        if (s === me) { const hi = hand[s].indexOf(e.role); idx = rev[s] + (hi >= 0 ? hi : 0); }
        const key = `cs:${s}:${idx}`;
        groups.push(one(e, {
          hide: [key],
          fx: [{ t: "claim", seat: s, role: e.role, st: "proved" }],
          fl: [{ face: { r: e.role }, segs: [{ from: key, to: "stage", dur: 420, flip: s === me ? undefined : "up", arc: 20 }, { from: "stage", to: "stage", dur: 650 }, { from: "stage", to: "deck", dur: 420, flip: "down", arc: 10 }] }],
        }));
        const nf = s === me ? finalHand[idx - rev[s]] ?? null : null;
        if (s === me) { const hi = hand[s].indexOf(e.role); if (hi >= 0) hand[s][hi] = nf ?? -1; }
        groups.push({ fx: [], hide: [key], fl: [{ face: { r: nf }, segs: [{ from: "deck", to: key, dur: 420, flip: nf !== null ? "up" : undefined, arc: 16 }], reveal: [key] }] });
        break;
      }
      case "failed":
        groups.push(one(e, { fx: [{ t: "claim", seat: e.seat, role: e.role, st: "caught" }, { t: "flash", seat: e.seat, cls: "bad" }], wait: ANIM_MS.failed }));
        break;
      case "block":
        groups.push(one(e, { fx: [{ t: "claim", seat: e.seat, role: e.role, st: "claimed" }], wait: ANIM_MS.block * 0.7 }));
        break;
      case "allowed":
      case "fail":
        groups.push(one(e, { wait: 350 }));
        break;
      case "lose": {
        const s = e.seat;
        const r0 = rev[s];
        let from = r0;
        if (s === me) { const hi = hand[s].indexOf(e.role); from = r0 + (hi >= 0 ? hi : 0); if (hi >= 0) hand[s].splice(hi, 1); }
        rev[s]++;
        const hide: string[] = [];
        for (let i = r0; i < 2; i++) hide.push(`cs:${s}:${i}`);
        groups.push(one(e, {
          hide,
          fx: [{ t: "flash", seat: s, cls: "bad" }],
          fl: [{ face: { r: e.role }, segs: [{ from: `cs:${s}:${from}`, to: `cs:${s}:${r0}`, dur: 520, flip: s === me ? undefined : "up", arc: 12 }], reveal: hide }],
          wait: 350,
        }));
        break;
      }
      case "eliminated": {
        const fx: Fx[] = [];
        if (e.coins > 0) {
          lag[e.seat] -= e.coins;
          fx.push({ t: "lag", seat: e.seat, amt: e.coins });
          groups.push(one(e, { fx, fl: coinFlights(`coin:${e.seat}`, "treasury", e.coins, null), wait: 500 }));
        } else groups.push(one(e, { wait: 600 }));
        break;
      }
      case "exchangeDraw":
        groups.push(one(e, { fl: [0, 1].map((i) => ({ face: { r: null } as Face, segs: [{ from: "deck", to: `cs:${e.seat}:1`, dur: 420, delay: i * 140, arc: 20 }] })) }));
        break;
      case "exchangeDone":
        groups.push(one(e, { fl: [0, 1].map((i) => ({ face: { r: null } as Face, segs: [{ from: `cs:${e.seat}:1`, to: "deck", dur: 420, delay: i * 140, arc: 20 }] })) }));
        break;
      case "gameOver":
        groups.push(one(e, { wait: 400 }));
        break;
    }
  }
  return { groups, lag };
}

export { ACTIONS };
