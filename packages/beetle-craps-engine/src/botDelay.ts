import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { deal: 1700, offer: 650, peek: 450, pass: 650, reveal: 1500, gameOver: 600 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "start") t += ANIM_MS.deal;
    else if (e.type === "offer") t += ANIM_MS.offer;
    else if (e.type === "peek") t += ANIM_MS.peek;
    else if (e.type === "pass") t += ANIM_MS.pass;
    else if (e.type === "reveal") t += ANIM_MS.reveal;
  }
  return t;
}

/**
 * Delay before the next bot acts, given what just happened. Long enough for the client to
 * finish animating the previous step plus a beat of "thinking", shorter when bots follow bots.
 * Shared by the worker and solo mode.
 */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 100;
  if (lastEvents.some((e) => e.type === "start")) return ANIM_MS.deal + 500 + rng() * 100; // the deal animation plays first
  const beat = prevActorWasBot ? 450 : 700;
  return Math.max(800, animationMs(lastEvents) + beat + rng() * 250);
}
