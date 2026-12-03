import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = {
  deal: 1700,
  action: 700,
  coins: 750,
  challenge: 1100,
  proven: 1300,
  failed: 900,
  block: 800,
  lose: 1100,
  exchange: 900,
  eliminated: 1000,
  turn: 250,
};

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    switch (e.type) {
      case "start": t += ANIM_MS.deal; break;
      case "action": t += ANIM_MS.action; break;
      case "coins": t += ANIM_MS.coins; break;
      case "challenge": t += ANIM_MS.challenge; break;
      case "proven": t += ANIM_MS.proven; break;
      case "failed": t += ANIM_MS.failed; break;
      case "block": t += ANIM_MS.block; break;
      case "lose": t += ANIM_MS.lose; break;
      case "exchangeDraw":
      case "exchangeDone": t += ANIM_MS.exchange; break;
      case "eliminated": t += ANIM_MS.eliminated; break;
      case "turn": t += ANIM_MS.turn; break;
      default: break;
    }
  }
  return t;
}

/**
 * Delay before the next bot acts, given what just happened. Long enough for the client to
 * finish animating the previous step (plus a short beat). Shared by the worker and solo mode.
 */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 100;
  if (lastEvents.some((e) => e.type === "start")) return ANIM_MS.deal + 500 + rng() * 100; // the deal animation plays first
  const beat = prevActorWasBot ? 250 : 400;
  return Math.max(600, animationMs(lastEvents) + beat + rng() * 200);
}
