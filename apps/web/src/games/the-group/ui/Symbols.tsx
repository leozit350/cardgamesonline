import type { TaskSpec } from "@cgo/the-group-engine";
import { SUIT, SuitIcon, FlagIcon } from "./Art";

/**
 * Task symbols: a compact notation for every task kind, so tasks can be read at a glance (full text stays in the
 * tooltip, the task sheet and the help). Every task is "win ...": cards are cards in tricks you win.
 *   card chip = that card, suit symbol = any card of the colour, number chip = any colour card of that value,
 *   trick icon = a trick you win, flag = the captain, "x" = none / never, "<-" = won with / as the winner.
 */
export type G =
  | { k: "card"; s: string; v: number }
  | { k: "suit"; s: string }
  | { k: "val"; v: number | string }
  | { k: "t"; t: string; cls?: string }
  | { k: "trick" }
  | { k: "flag" }
  | { k: "any" }
  | { k: "lock" }
  | { k: "no" };

const t = (x: string, cls = ""): G => ({ k: "t", t: x, cls });
const card = (r: { suit: string; value: number }): G => ({ k: "card", s: r.suit, v: r.value });
const suit = (s: string): G => ({ k: "suit", s });
const val = (v: number | string): G => ({ k: "val", v });
const TRICK: G = { k: "trick" };
const NO: G = { k: "no" };
const TRUMP = suit("trump");
const rng = (a: number, b: number) => (a === b ? `${a}` : `${a}-${b}`);

export function glyphsOf(s: TaskSpec): G[] {
  switch (s.kind) {
    case "winCard": return [card(s.card)];
    case "winCards": return s.cards.map(card);
    case "winCardWith": return [card(s.target), t("←"), card(s.using)];
    case "winCardWithTrump": return [card(s.target), t("←"), TRUMP];
    case "winValueWith": return [val(s.target), t("←"), val(s.using)];
    case "trickWithValue": return [TRICK, t("←"), val(s.value)];
    case "winCardLast": return [card(s.card), t("last")];
    case "valueCount": return [t(s.cmp === "atLeast" ? `≥${s.n}` : `=${s.n}`, "op"), val(s.value)];
    case "allOfValue": return [t("4×", "op"), val(s.value)];
    case "suitCards": return [t(`≥${s.n}`, "op"), suit(s.suit)];
    case "suitExact": return s.parts.flatMap((p) => [t(`=${p.n}`, "op"), suit(p.suit)]);
    case "eachSuit": return [t("1+", "op"), suit("pink"), suit("blue"), suit("green"), suit("yellow")];
    case "wholeSuit": return [t("all 9", "op"), { k: "any" }];
    case "noSuit": return [NO, suit(s.suit)];
    case "noSuits": return [NO, ...s.suits.map(suit)];
    case "noValue": return [NO, val(s.value)];
    case "noValues": return [NO, ...s.values.map(val)];
    case "moreSuitThan": return [suit(s.a), t(">"), suit(s.b)];
    case "equalSuits": return [suit(s.a), t("="), suit(s.b)];
    case "equalSuitsTrick": return [TRICK, suit(s.a), t("="), suit(s.b)];
    case "exactTrumps": return s.n === 0 ? [NO, TRUMP] : [t(`=${s.n}`, "op"), TRUMP];
    case "onlyTrumps": return [card({ suit: "trump", value: s.values[0] }), t("only")];
    case "winWithTrump": return [TRICK, t("←"), TRUMP, t(`×${s.n}`, "op")];
    case "exactTricks": return s.n === 0 ? [NO, TRICK] : [t(`=${s.n}`, "op"), TRICK];
    case "atLeastTricks": return [t(`≥${s.n}`, "op"), TRICK];
    case "atMostTricks": return [t(`≤${s.n}`, "op"), TRICK];
    case "moreThanCaptain": return [TRICK, t(">"), { k: "flag" }];
    case "fewerThanCaptain": return [TRICK, t("<"), { k: "flag" }];
    case "sameAsCaptain": return [TRICK, t("="), { k: "flag" }];
    case "mostTricks": return [TRICK, t("> all")];
    case "fewestTricks": return [TRICK, t("< all")];
    case "moreThanOthers": return [TRICK, t("> Σ")];
    case "predict": return s.hidden ? [t("=?", "op"), TRICK, { k: "lock" }] : [t("=?", "op"), TRICK];
    case "onlyFirstTrick": return [t("only"), t("#1", "pos")];
    case "onlyLastTrick": return [t("only"), t("last", "pos")];
    case "firstTrick": return [t("#1", "pos")];
    case "firstTricks": return [t(`#1-${s.k}`, "pos")];
    case "lastTrick": return [t("last", "pos")];
    case "firstAndLast": return [t("#1", "pos"), t("+"), t("last", "pos")];
    case "trickNumber": return [t(`#${s.k}`, "pos")];
    case "noneOfFirst": return [NO, t(`#1-${s.k}`, "pos")];
    case "consecutive": return [t(`≥${s.n}`, "op"), TRICK, t("in a row", "sm")];
    case "exactRun": return [t(`=${s.n}`, "op"), TRICK, t("in a row", "sm")];
    case "neverInRow": return [NO, TRICK, TRICK];
    case "neverLead": return [NO, t("lead", "sm"), ...s.suits.map(suit)];
    case "trickOdd": return [TRICK, t("odd")];
    case "trickEven": return [TRICK, t("even")];
    case "trickBelow": return [TRICK, t(`Σ<${s.n}`)];
    case "trickAbove": return [TRICK, t(`Σ>${s.n}`)];
    case "trickRange": return [TRICK, t(`Σ${rng(s.min, s.max)}`)];
    case "trickAllAbove": return [TRICK, t(`all >${s.n}`)];
    case "trickAllBelow": return [TRICK, t(`all <${s.n}`)];
    case "fullSuitsTrick": return [TRICK, suit("pink"), suit("blue"), suit("green"), suit("yellow")];
    case "noHighWin": return [NO, TRICK, t("←"), t(`${s.min}+`, "pos")];
  }
}

function Glyph({ g }: { g: G }) {
  switch (g.k) {
    case "card": {
      const m = SUIT[g.s];
      return <span class="sg sg-card" style={{ "--sc": m.c, "--sb": m.bg, "--si": m.ink }}><b>{g.v}</b><SuitIcon suit={g.s} /></span>;
    }
    case "suit": return <span class="sg sg-suit" style={{ color: SUIT[g.s].c }}><SuitIcon suit={g.s} /></span>;
    case "val": return <span class="sg sg-val"><b>{g.v}</b></span>;
    case "t": return <span class={`sg sg-t ${g.cls ?? ""}`}>{g.t}</span>;
    case "trick": return (
      <svg class="sg sg-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="12" height="16" rx="2.5" fill="#fff" stroke="currentColor" stroke-width="2" /><rect x="9.5" y="2" width="12" height="16" rx="2.5" fill="currentColor" stroke="currentColor" stroke-width="2" /></svg>
    );
    case "flag": return <span class="sg sg-flag"><FlagIcon /></span>;
    case "any": return <span class="sg sg-any" />;
    case "lock": return (
      <svg class="sg sg-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2.5" fill="currentColor" /><path d="M8 11 V8 a4 4 0 0 1 8 0 V11" /></svg>
    );
    case "no": return (
      <svg class="sg sg-ic sg-no" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M5 5 L19 19 M19 5 L5 19" /></svg>
    );
  }
}

export function GlyphRow({ glyphs, class: cls = "" }: { glyphs: G[]; class?: string }) {
  return <span class={`grp-sym ${cls}`} aria-hidden="true">{glyphs.map((g, i) => <Glyph key={i} g={g} />)}</span>;
}

export function Symbols({ spec, class: cls = "" }: { spec: TaskSpec; class?: string }) {
  return <GlyphRow glyphs={glyphsOf(spec)} class={cls} />;
}

/** Legend entries shown in the help sheet. */
export const LEGEND: { g: G[]; text: string }[] = [
  { g: [card({ suit: "pink", value: 9 })], text: "win this card (it must be in a trick you win)" },
  { g: [card({ suit: "blue", value: 4 }), t("←"), card({ suit: "trump", value: 1 })], text: "win it while that card of yours wins the trick (a summit symbol: any summit)" },
  { g: [t("≥4", "op"), suit("green")], text: "win at least 4 cards of this colour (= exactly, ≤ at most)" },
  { g: [val(7)], text: "any colour card with this value; 4× means all four of them" },
  { g: [t("1+", "op"), suit("pink"), suit("blue"), suit("green"), suit("yellow")], text: "at least one card of each colour" },
  { g: [{ k: "any" }, t("all 9", "op")], text: "all nine cards of one colour" },
  { g: [NO, suit("blue")], text: "win none of these (a cross means none or never)" },
  { g: [t("=2", "op"), TRUMP], text: "the summit (trump) cards" },
  { g: [t("=2", "op"), TRICK], text: "win exactly 2 tricks (≥ at least, ≤ at most, a cross: none)" },
  { g: [TRICK, t(">"), { k: "flag" }], text: "more tricks than the captain (< fewer, = equal)" },
  { g: [TRICK, t("> all")], text: "more tricks than every other player (> Σ: more than all the others together)" },
  { g: [t("=?", "op"), TRICK, { k: "lock" }], text: "predict your tricks (a lock: kept secret until the end)" },
  { g: [t("#1", "pos"), t("+"), t("last", "pos")], text: "the first / the last / the numbered trick (#1-3: the first three)" },
  { g: [t("≥3", "op"), TRICK, t("in a row", "sm")], text: "tricks won one after the other" },
  { g: [NO, t("lead", "sm"), suit("pink"), suit("green")], text: "never lead with these colours" },
  { g: [TRICK, t("Σ>25")], text: "one trick won: Σ is the total of its cards; odd / even / all >n / all four colours" },
  { g: [NO, TRICK, t("←"), t("8+", "pos")], text: "never win a trick with a card of at least this value" },
];
