import type { Card, GameState, HeldCard } from "../src";

export const hc = (a: number, b: number, flipped = false, id = a * 100 + b): HeldCard => ({
  card: { id, a: Math.min(a, b), b: Math.max(a, b) } as Card,
  flipped,
});
/** Held card showing `top` on top (bottom irrelevant). */
export const top = (v: number, id = v * 1000 + Math.floor(Math.random() * 1)): HeldCard =>
  v <= 9 ? { card: { id, a: v, b: v + 1 }, flipped: false } : { card: { id, a: 9, b: 10 }, flipped: true };
export const tops = (...vs: number[]): HeldCard[] => vs.map((v, i) => top(v, 500 + i));

/** Put a game in play phase with given hands. */
export function setupPlay(state: GameState, hands: HeldCard[][], turn = 0): GameState {
  const s: GameState = JSON.parse(JSON.stringify(state));
  s.phase = "play";
  s.turn = turn;
  s.startSeat = turn;
  s.active = null;
  s.players.forEach((p, i) => {
    p.hand = hands[i] ?? [];
    p.handPublic = p.hand.map(() => false);
    p.flipDecided = true;
    p.captured = 0;
    p.scoutTokens = 0;
    p.scoutShowAvailable = true;
  });
  return s;
}
