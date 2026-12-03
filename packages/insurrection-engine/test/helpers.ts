import { newGame, COPIES, NUM_ROLES, type Action, type GameState, type PlayerCount, type Role } from "../src";
import { apply as applyRaw } from "../src";

/** Build a state with exact hands, coins and turn; the deck is everything else, in a fixed order. */
export function mk(hands: Role[][], opts: { coins?: number[]; turn?: number; revealed?: Role[][]; deck?: Role[] } = {}): GameState {
  const n = hands.length as PlayerCount;
  const base = newGame({ numPlayers: n, seed: 1 }).state;
  const left = new Array<number>(NUM_ROLES).fill(COPIES);
  const revealed = opts.revealed ?? hands.map(() => []);
  for (const h of hands) for (const r of h) left[r]--;
  for (const h of revealed) for (const r of h) left[r]--;
  const deck: Role[] = opts.deck ? opts.deck.slice() : [];
  const used = new Array<number>(NUM_ROLES).fill(0);
  for (const r of deck) used[r]++;
  for (let r = 0; r < NUM_ROLES; r++) for (let i = used[r]; i < left[r]; i++) deck.push(r);
  return {
    ...base,
    phase: "action",
    turn: opts.turn ?? 0,
    players: hands.map((h, i) => ({ cards: h.slice(), revealed: revealed[i].slice(), coins: opts.coins?.[i] ?? 2 })),
    deck,
    pending: null,
    winner: null,
    log: [],
    turnNo: 0,
  };
}

export function act(s: GameState, seat: number, a: Action) {
  return applyRaw(s, seat, a);
}

export const T = 0, I = 1, C = 2, E = 3, S = 4;
