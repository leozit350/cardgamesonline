import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { deal: 1600, takeTask: 500, play: 500, trickWon: 900, communicate: 900, missionEnd: 1200 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "missionStart") t += ANIM_MS.deal;
    else if (e.type === "taskTaken") t += ANIM_MS.takeTask;
    else if (e.type === "play") t += ANIM_MS.play;
    else if (e.type === "trickWon") t += ANIM_MS.trickWon;
    else if (e.type === "communicate") t += ANIM_MS.communicate;
    else if (e.type === "missionEnd") t += ANIM_MS.missionEnd;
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
  if (lastEvents.some((e) => e.type === "missionStart")) return ANIM_MS.deal + 300 + rng() * 100; // the deal animation plays first
  if (lastEvents.every((e) => e.type === "revealPass")) return 120 + rng() * 80; // bots confirm "no reveal" quickly
  const ms = animationMs(lastEvents);
  if (ms === 0) return 600 + rng() * 100;
  const beat = prevActorWasBot ? 120 : 250;
  return Math.max(450, ms + beat + rng() * 100);
}
