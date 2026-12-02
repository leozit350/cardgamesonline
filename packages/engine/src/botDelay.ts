import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with apps/web/src/anim.ts. */
export const ANIM_MS = { scout: 650, scoutFlip: 700, show: 600, showPerCard: 60, handFlip: 390 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    if (e.type === "scout") t += e.flipped ? ANIM_MS.scoutFlip : ANIM_MS.scout;
    else if (e.type === "show") t += ANIM_MS.show + ANIM_MS.showPerCard * Math.max(0, e.cards.length - 1);
    else if (e.type === "handFlipped" && e.flipped) t += ANIM_MS.handFlip;
  }
  return t;
}

/**
 * Delay before the next bot acts, given what just happened. Long enough for the client to
 * finish animating the previous move (plus a short beat), short when bots follow bots.
 * Shared by the worker and solo mode.
 */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 100;
  const playEvents = lastEvents.some((e) => e.type === "show" || e.type === "scout");
  if (!playEvents) return 250 + rng() * 150; // flip-phase decisions
  const beat = prevActorWasBot ? 120 : 220;
  return Math.max(450, animationMs(lastEvents) + beat + rng() * 100);
}
