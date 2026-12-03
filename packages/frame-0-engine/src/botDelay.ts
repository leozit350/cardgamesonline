import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { draw: 450, place: 550, discardDrawn: 450, reshuffle: 800, frame0: 900, pass: 350, deal: 1400 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "roundStart") t += ANIM_MS.deal;
    else if (e.type === "draw") t += ANIM_MS.draw;
    else if (e.type === "place") t += ANIM_MS.place;
    else if (e.type === "discardDrawn") t += ANIM_MS.discardDrawn;
    else if (e.type === "reshuffle") t += ANIM_MS.reshuffle;
    else if (e.type === "pass") t += ANIM_MS.pass;
    else if (e.type === "frame0") t += ANIM_MS.frame0;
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
  const beat = prevActorWasBot ? 120 : 250;
  return Math.max(450, animationMs(lastEvents) + beat + rng() * 100);
}
