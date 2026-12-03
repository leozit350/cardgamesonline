import { apply, makeCard, newGame, type Action, type GameState, type PlayerCount } from "../src";

export const FLOWER = 0; // suit indices: 0 Pebble, 1 Leaf, 2 Wave, 3 Flame
export const c = (suit: number, rank: number): number => makeCard(suit, rank);
export const WISP = 56;
export const ECHO = 57;
export const TITAN = 58;
export const DRIFTER = 59;

export function fresh(n: PlayerCount = 4, seed = 1): GameState {
  return newGame({ numPlayers: n, seed }).state;
}

/** A state in the play phase with the given hands (one list per seat) and `leader` on the clock. */
export function playState(o: { hands: number[][]; trump?: number; leader?: number; bets?: number[]; round?: number; scores?: number[] }): GameState {
  const n = o.hands.length as PlayerCount;
  const s: GameState = JSON.parse(JSON.stringify(fresh(n, 5)));
  const leader = o.leader ?? 0;
  s.phase = "play";
  s.hands = o.hands.map((h) => h.slice().sort((a, b) => a - b));
  s.betCards = o.hands.map(() => []);
  s.bets = o.bets ? o.bets.slice() : o.hands.map(() => 0);
  s.publicBets = s.bets.slice();
  s.dealer = (leader + n - 1) % n;
  s.trump = o.trump ?? 0;
  s.round = o.round ?? 0;
  if (o.scores) s.scores = o.scores.slice();
  s.betOrder = [];
  s.leaders = [];
  s.trick = { leader, plays: [], leadSuit: null };
  s.turn = leader;
  s.trickNo = 0;
  s.tricksWon = o.hands.map(() => 0);
  s.forfeit = o.hands.map(() => false);
  s.played = [];
  return s;
}

/** Play a list of [seat, card, suit?] moves in order. */
export function run(s: GameState, moves: [number, number, number?][]): GameState {
  let st = s;
  for (const [seat, card, suit] of moves) {
    const a: Action = suit === undefined ? { type: "play", card } : { type: "play", card, suit };
    st = apply(st, seat, a).state;
  }
  return st;
}
