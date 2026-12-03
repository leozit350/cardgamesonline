import { apply, newGame, type Action, type GameState, type PlayerCount } from "../src";

export function fresh(n: PlayerCount = 4, seed = 1): GameState {
  return newGame({ numPlayers: n, seed }).state;
}

/** A state in the offer phase with given hands (kinds) and rows (per seat: kind -> count), `turn` on the clock. */
export function mk(o: { hands: number[][]; rows?: Record<number, number>[]; turn?: number }): GameState {
  const n = o.hands.length as PlayerCount;
  const s: GameState = JSON.parse(JSON.stringify(fresh(n, 5)));
  s.hands = o.hands.map((h) => h.slice().sort((a, b) => a - b));
  s.rows = o.hands.map((_, i) => {
    const r = new Array(8).fill(0);
    for (const [k, v] of Object.entries(o.rows?.[i] ?? {})) r[Number(k)] = v;
    return r;
  });
  s.turn = o.turn ?? 0;
  s.phase = "offer";
  s.transit = null;
  return s;
}

export function run(s: GameState, moves: [number, Action][]): GameState {
  let st = s;
  for (const [seat, a] of moves) st = apply(st, seat, a).state;
  return st;
}
