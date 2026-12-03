import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client's animations. */
export const ANIM_MS = { deal: 1400, roundStart: 1400, take: 450, camels: 650, exchange: 900, sell: 800, refill: 450 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "roundStart") t += ANIM_MS.roundStart;
    else if (e.type === "takeGood") t += ANIM_MS.take;
    else if (e.type === "takeCamels") t += ANIM_MS.camels;
    else if (e.type === "exchange") t += ANIM_MS.exchange;
    else if (e.type === "sell") t += ANIM_MS.sell;
    else if (e.type === "refill") t += ANIM_MS.refill;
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
