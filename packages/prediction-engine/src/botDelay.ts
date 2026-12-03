import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { deal: 1700, roundStart: 1700, bet: 500, reveal: 700, play: 550, trickEnd: 1000, forfeit: 700 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "roundStart") t += ANIM_MS.roundStart;
    else if (e.type === "bet") t += ANIM_MS.bet;
    else if (e.type === "reveal") t += ANIM_MS.reveal;
    else if (e.type === "play") t += ANIM_MS.play;
    else if (e.type === "trickEnd") t += ANIM_MS.trickEnd;
    else if (e.type === "forfeit") t += ANIM_MS.forfeit;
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
  if (lastEvents.some((e) => e.type === "roundStart")) return ANIM_MS.deal + 400 + rng() * 100; // the deal animation plays first
  const playEvents = lastEvents.some((e) => e.type !== "roundStart" && e.type !== "roundEnd" && e.type !== "gameOver");
  if (!playEvents) return 700 + rng() * 100;
  const beat = prevActorWasBot ? 150 : 300;
  return Math.max(450, animationMs(lastEvents) + beat + rng() * 120);
}
