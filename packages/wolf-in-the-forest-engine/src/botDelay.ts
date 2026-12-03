import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { deal: 1600, roundStart: 1600, play: 450, swap: 800, draw: 600, bury: 600, trickEnd: 1100 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "roundStart") t += ANIM_MS.roundStart;
    else if (e.type === "play") t += ANIM_MS.play;
    else if (e.type === "swap") t += ANIM_MS.swap;
    else if (e.type === "draw") t += ANIM_MS.draw;
    else if (e.type === "bury") t += ANIM_MS.bury;
    else if (e.type === "trickEnd") t += ANIM_MS.trickEnd;
  }
  return t;
}

/**
 * Delay before the next bot acts, given what just happened. Long enough for the client to
 * finish animating the previous step (plus a short beat), shorter when bots follow bots.
 * Shared by the worker and solo mode.
 */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 100;
  if (lastEvents.some((e) => e.type === "roundStart")) return ANIM_MS.deal + 300 + rng() * 100; // the deal animation plays first
  const playEvents = lastEvents.some((e) => e.type !== "roundStart" && e.type !== "roundEnd" && e.type !== "gameOver");
  if (!playEvents) return 700 + rng() * 100;
  const beat = prevActorWasBot ? 250 : 350;
  return Math.max(600, animationMs(lastEvents) + beat + rng() * 150);
}
