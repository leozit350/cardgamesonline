import type { GameEvent } from "./types";

/** Approximate client animation lengths (ms) for each event; keep in sync with the web client. */
export const ANIM_MS = { turnStart: 900, reveal: 450, pirate: 500, combat: 1300, build: 350, trade: 400, take: 500, flightEnd: 500, mission: 600 };

/** How long the client needs to play these events. */
export function animationMs(events: readonly GameEvent[]): number {
  let t = 0;
  for (const e of events) {
    switch (e.type) {
      case "turnStart": t += ANIM_MS.turnStart; break;
      case "reveal": t += ANIM_MS.reveal; break;
      case "pirateAppears": t += ANIM_MS.pirate; break;
      case "combat": t += ANIM_MS.combat; break;
      case "build": t += ANIM_MS.build; break;
      case "trade": t += ANIM_MS.trade; break;
      case "station": case "colonize": t += ANIM_MS.take; break;
      case "mission": t += ANIM_MS.mission; break;
      case "flightEnd": t += ANIM_MS.flightEnd; break;
    }
  }
  return t;
}

/**
 * Delay before the next bot step, given what just happened: long enough for the client to
 * animate the previous step plus a beat so people can follow. Shared by the worker and solo mode.
 */
export function botDelayMs(lastEvents: readonly GameEvent[] | null | undefined, prevActorWasBot: boolean, rng: () => number = Math.random): number {
  if (!lastEvents || lastEvents.length === 0) return 800 + rng() * 150;
  const beat = prevActorWasBot ? 420 : 520;
  return Math.max(600, animationMs(lastEvents) + beat + rng() * 150);
}
