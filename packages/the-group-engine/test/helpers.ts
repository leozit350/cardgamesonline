import { apply, cardById, makeCard, newGame, sortHand, type Card, type GameState, type TaskInstance, type Modifier } from "../src";

/** "p9" pink 9, "b3" blue 3, "g7" green 7, "y1" yellow 1, "t4" trump 4. */
export function C(code: string): Card {
  const suit = { p: "pink", b: "blue", g: "green", y: "yellow", t: "trump" }[code[0]] as Card["suit"];
  return makeCard(suit, Number(code.slice(1)));
}

export function fresh(n: 3 | 4 | 5 = 4, seed = 1, mission = 1): GameState {
  return newGame({ numPlayers: n, seed, mode: "campaign", mission }).state;
}

/** A state in the play phase with the given hands (card codes per seat). */
export function playState(
  hands: string[][],
  tasks: { id: string; owner: number; order?: number }[],
  o: { captain?: number; modifiers?: Modifier[]; mission?: number } = {},
): GameState {
  const n = hands.length as 3 | 4 | 5;
  const s: GameState = JSON.parse(JSON.stringify(fresh(n, 7, o.mission ?? 1)));
  s.hands = hands.map((h) => sortHand(h.map(C)));
  s.tasks = tasks.map((t): TaskInstance => ({ id: t.id, owner: t.owner, status: "pending", ...(t.order !== undefined ? { order: t.order } : {}) }));
  s.phase = "play";
  s.signal = null;
  s.captain = o.captain ?? 0;
  s.leader = s.captain;
  s.turn = s.captain;
  s.trick = [];
  s.tricks = [];
  s.comms = [];
  s.commUsed = hands.map(() => false);
  s.modifiers = o.modifiers ?? [];
  s.totalTricks = Math.min(...hands.map((h) => h.length));
  s.draftExtra = false;
  s.result = null;
  return s;
}

export function play(s: GameState, ...codes: string[]): GameState {
  let st = s;
  for (const code of codes) {
    // a reveal window between tricks: everybody declines
    while (st.phase === "play" && st.revealPending?.length) st = apply(st, st.revealPending[0], { type: "passReveal" }).state;
    st = apply(st, st.turn, { type: "play", cardId: C(code).id }).state;
  }
  return st;
}

export { cardById };
