import { apply, newGame, legalActions, type Action, type GameState } from "../src/index";
import { clone } from "../src/clone";

/** A game past setup: both seats chose modules (default storage + command); seat `start` is on the clock. */
export function ready(seed = 1, start = 0, mods: [string, string] = ["storage", "command"]): GameState {
  let s = newGame({ numPlayers: 2, seed, startSeat: start }).state;
  s = apply(s, s.turn, { type: "chooseModules", modules: mods as never }).state;
  s = apply(s, s.turn, { type: "chooseModules", modules: mods as never }).state;
  if (s.step === "produce") s = apply(s, s.turn, { type: "produce", colony: s.produceOptions[0] }).state;
  return s;
}

/** Copy a state and put `cards` on top of sector `sector` (first card = drawn first). */
export function stackTop(s0: GameState, sector: number, cards: number[]): GameState {
  const s = clone(s0);
  for (let i = 0; i < s.sectors.length; i++) s.sectors[i] = s.sectors[i].filter((c) => !cards.includes(c));
  s.reserve = s.reserve.filter((c) => !cards.includes(c));
  s.sectors[sector].push(...cards.slice().reverse());
  // Keep every sector at its size: surplus bottom cards go to the bottom of the reserve, gaps are filled from it.
  while (s.sectors[sector].length > 9) s.reserve.unshift(s.sectors[sector].shift() as number);
  for (const st of s.sectors) while (st.length < 9) st.unshift(s.reserve.shift() as number);
  return s;
}

export function act(s: GameState, a: Action): GameState {
  return apply(s, s.turn, a).state;
}

export function edit(s0: GameState, f: (s: GameState) => void): GameState {
  const s = clone(s0);
  f(s);
  return s;
}

/** Every sector card is somewhere exactly once. */
export function cardCensus(s: GameState): number[] {
  const all: number[] = [];
  for (const st of s.sectors) all.push(...st);
  all.push(...s.reserve);
  if (s.flight) {
    for (const e of s.flight.path) if (e.card !== null) all.push(e.card);
    if (s.flight.pirate !== null) all.push(s.flight.pirate);
  }
  for (const p of s.players) all.push(...p.colonies.filter((c) => c < 64), ...p.stations, ...p.pirates);
  return all.sort((a, b) => a - b);
}

export { legalActions };
