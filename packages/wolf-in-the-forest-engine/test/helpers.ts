import { newGame, parseCard, sortHand, type Card, type GameState } from "../src";

export const c = (id: string): Card => parseCard(id);
export const cs = (ids: string): Card[] => (ids.trim() ? ids.trim().split(/\s+/).map(parseCard) : []);

export function fresh(seed = 1): GameState {
  return newGame({ numPlayers: 2, seed }).state;
}

/**
 * Deep-copy a fresh game and override pieces. Seat 0 is on the turn (leading) unless `turn`/`trick` say otherwise.
 * Hands/pile are not validated to be a proper deck split: tests only use what they set.
 */
export function setup(o: {
  hand0?: string;
  hand1?: string;
  decree?: string;
  pile?: string;
  turn?: number;
  trickNo?: number;
  tricks?: [number, number];
  played?: string;
  lead?: { seat: number; card: string };
  seed?: number;
} = {}): GameState {
  const s: GameState = JSON.parse(JSON.stringify(fresh(o.seed ?? 1)));
  s.turn = o.turn ?? 0;
  if (o.hand0 !== undefined) s.players[0].hand = sortHand(cs(o.hand0));
  if (o.hand1 !== undefined) s.players[1].hand = sortHand(cs(o.hand1));
  if (o.decree) s.decree = c(o.decree);
  if (o.pile !== undefined) s.pile = cs(o.pile);
  if (o.trickNo !== undefined) s.trickNo = o.trickNo;
  if (o.tricks) {
    s.players[0].tricksWon = o.tricks[0];
    s.players[1].tricksWon = o.tricks[1];
  }
  if (o.played !== undefined) s.played = cs(o.played);
  if (o.lead) {
    s.trick = { leader: o.lead.seat, plays: [{ seat: o.lead.seat, card: c(o.lead.card) }] };
    s.turn = 1 - o.lead.seat;
  }
  return s;
}
