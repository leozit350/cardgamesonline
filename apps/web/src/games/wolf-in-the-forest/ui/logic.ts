import { legalPlays, same, type Card, type PlayerView } from "@cgo/wolf-in-the-forest-engine";
import { SUIT, cardName } from "./Art";

export type Mode = "none" | "play" | "swap" | "bury";

export interface Analysis {
  mode: Mode;
  /** Cards from my hand I may choose in this mode. */
  legal: Card[];
  /** One-line instruction for the prompt. */
  hint: string;
  /** Why a non-legal card cannot be played (play mode). */
  why: (c: Card) => string;
}

const none: Analysis = { mode: "none", legal: [], hint: "", why: () => "" };

export function analyze(v: PlayerView, me: number): Analysis {
  const hand = v.seats[me].hand ?? [];
  if (v.phase !== "play" || v.turn !== me) return none;
  if (v.pending && v.pending.seat === me) {
    if (v.pending.kind === "swap") {
      return { mode: "swap", legal: hand.slice(), hint: `Magpie: swap a card from your hand with the decree card (${cardName(v.decree)}), or keep the decree. Drag it onto the decree or tap it.`, why: () => "" };
    }
    return { mode: "bury", legal: hand.slice(), hint: "Mole: you drew a card. Choose any card to put under the draw pile. Drag it onto the pile or tap it.", why: () => "" };
  }
  const led = v.trick && v.trick.plays.length > 0 ? v.trick.plays[0].card : null;
  const legal = legalPlays(hand, led);
  const ofSuit = led ? hand.filter((c) => c.suit === led.suit) : [];
  let hint: string;
  if (!led) hint = "Your lead: play any card. Drag it to the table or tap it.";
  else if (ofSuit.length === 0) hint = `You have no ${SUIT[led.suit].name}: play any card.`;
  else if (led.rank === 11) hint = `Stag led: play your ${SUIT[led.suit].name} 1 or your highest ${SUIT[led.suit].name}.`;
  else hint = `Follow suit: play a ${SUIT[led.suit].name} card.`;
  const why = (c: Card): string => {
    if (!led || legal.some((l) => same(l, c))) return "";
    if (led.rank === 11 && ofSuit.length > 0) return `Against a Stag you must play your ${SUIT[led.suit].name} 1 or your highest ${SUIT[led.suit].name}.`;
    return `You must follow suit: play a ${SUIT[led.suit].name} card.`;
  };
  return { mode: "play", legal, hint, why };
}

export const isLegalCard = (an: Analysis, c: Card): boolean => an.legal.some((l) => same(l, c));
