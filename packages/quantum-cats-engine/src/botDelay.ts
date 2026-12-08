import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client. */
export const ANIM_MS = { deal: 1200, roundStart: 1200, discard: 150, predict: 350, play: 550, trickEnd: 1100, paradox: 1600 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "roundStart") t += ANIM_MS.roundStart;
    else if (e.type === "discard") t += ANIM_MS.discard;
    else if (e.type === "predict") t += ANIM_MS.predict;
    else if (e.type === "play") t += ANIM_MS.play;
    else if (e.type === "trickEnd") t += ANIM_MS.trickEnd;
    else if (e.type === "paradox") t += ANIM_MS.paradox;
  }
  return t;
}

/** Delay before the next bot acts, given what just happened. Shared by the worker and solo mode. */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 700 + rng() * 100;
  if (lastEvents.some((e) => e.type === "roundStart")) return ANIM_MS.deal + 500 + rng() * 300;
  if (lastEvents.every((e) => e.type === "discard")) return 250 + rng() * 400;
  const beat = prevActorWasBot ? 250 : 350;
  return Math.max(500, animationMs(lastEvents) + beat + rng() * 150);
}
