import { newGame, type CardType, type GameState, type Good } from "../src";

export function fresh(seed = 1): GameState {
  return newGame({ numPlayers: 2, seed }).state;
}

/** Deep-copy `s`, give seat 0 the turn, and apply overrides. */
export function setup(
  o: {
    hand?: Good[];
    hand1?: Good[];
    camels?: number;
    camels1?: number;
    market?: CardType[];
    deck?: CardType[];
    turn?: number;
    seed?: number;
  } = {},
): GameState {
  const s: GameState = JSON.parse(JSON.stringify(fresh(o.seed ?? 1)));
  s.turn = o.turn ?? 0;
  if (o.hand) s.players[0].hand = o.hand;
  if (o.hand1) s.players[1].hand = o.hand1;
  if (o.camels !== undefined) s.players[0].camels = o.camels;
  if (o.camels1 !== undefined) s.players[1].camels = o.camels1;
  if (o.market) s.market = o.market;
  if (o.deck) s.deck = o.deck;
  return s;
}

/** A long filler deck of goods so refills always succeed. */
export const FILLER: CardType[] = Array.from({ length: 20 }, () => "leather" as CardType);
