import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms); keep in sync with the web client. */
export const ANIM_MS = { deal: 1400, play: 550, draw: 300, bust: 1400, swap: 600 };

export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "start") t += ANIM_MS.deal;
    else if (e.type === "play") t += ANIM_MS.play;
    else if (e.type === "draw") t += ANIM_MS.draw;
    else if (e.type === "bust") t += ANIM_MS.bust;
    else if (e.type === "swap") t += ANIM_MS.swap;
  }
  return t;
}

/** Delay before the next bot acts, given what just happened. Shared by the worker and solo mode. */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 100;
  if (lastEvents.some((e) => e.type === "start")) return ANIM_MS.deal + 500 + rng() * 100;
  const beat = prevActorWasBot ? 450 : 650;
  return Math.max(800, animationMs(lastEvents) + beat + rng() * 250);
}
