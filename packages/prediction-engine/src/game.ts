import type { Action, ApplyResult, GameConfig, GameEvent, GameState, RoundRow, RoundSummary, Trick, TrickPlay } from "./types";
import { clone } from "./clone";
import { ECHO, ROUNDS, TRUMP_ORDER, betCardsFor, bonusFor, dealSizeFor, isPlayerCount } from "./playerCounts";
import { makeRng, shuffle } from "./rng";
import { RuleError, betValueOf, fullDeck, isCard, isSpecial, leadAnnouncements, leadSuitOf, playableCards, sortHand, suitOf, trickWinnerIndex } from "./rules";

function dealRound(prev: GameState | null, config: GameConfig, round: number): ApplyResult {
  const n = config.numPlayers;
  const rng = makeRng(prev ? prev.rngState : config.seed);
  const deck = shuffle(fullDeck(), rng.next);
  const hands: number[][] = [];
  const size = dealSizeFor(n);
  for (let s = 0; s < n; s++) hands.push(sortHand(deck.slice(s * size, (s + 1) * size)));
  const dealer = prev ? (prev.dealer + 1) % n : Math.floor(rng.next() * n);
  const scores = prev ? prev.scores.slice() : new Array(n).fill(0);
  // Leaders bet first and openly in rounds 2..7; the first and last rounds are fully concealed.
  let leaders: number[] = [];
  if (round > 0 && round < ROUNDS - 1) {
    const top = Math.max(...scores);
    leaders = scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  }
  const seatOrder: number[] = [];
  for (let i = 1; i <= n; i++) seatOrder.push((dealer + i) % n);
  const betOrder = [...seatOrder.filter((s) => leaders.includes(s)), ...seatOrder.filter((s) => !leaders.includes(s))];
  const state: GameState = {
    config: { ...config },
    round,
    phase: "bet",
    dealer,
    trump: TRUMP_ORDER[round],
    turn: betOrder[0],
    hands,
    betCards: hands.map(() => []),
    bets: new Array(n).fill(null),
    publicBets: new Array(n).fill(null),
    betOrder,
    leaders,
    trick: null,
    trickNo: 0,
    tricksWon: new Array(n).fill(0),
    forfeit: new Array(n).fill(false),
    voids: hands.map(() => [false, false, false, false]),
    played: [],
    scores,
    fulfilled: prev ? prev.fulfilled.slice() : new Array(n).fill(0),
    roundScores: prev ? prev.roundScores.map((r) => r.slice()) : hands.map(() => []),
    lastRound: prev ? prev.lastRound : null,
    winners: null,
    turnsThisRound: 0,
    rngState: rng.state,
    version: prev ? prev.version + 1 : 0,
  };
  return {
    state,
    events: [{ type: "roundStart", round, dealer, trump: state.trump, handSizes: hands.map((h) => h.length), betCount: betCardsFor(n), leaders: leaders.slice(), betOrder: betOrder.slice() }],
  };
}

export function newGame(config: GameConfig): ApplyResult {
  if (!isPlayerCount(config.numPlayers)) throw new RuleError("bad_config", "unsupported player count");
  return dealRound(null, config, 0);
}

export function nextRound(state: GameState): ApplyResult {
  if (state.phase !== "roundEnd") throw new RuleError("bad_phase", "round is not finished");
  return dealRound(state, state.config, state.round + 1);
}

export const tricksInRound = (n: number): number => dealSizeFor(n as 2) - betCardsFor(n as 2);

function nextSeat(s: GameState, seat: number): number {
  return (seat + 1) % s.config.numPlayers;
}

/** Start a trick led by `leader`; a leader holding only the Echo cannot lead: the card is forfeited, the lead passes left and the round scores 0 for them. */
function beginTrick(s: GameState, leader: number, events: GameEvent[]): void {
  const h = s.hands[leader];
  if (h.length === 1 && h[0] === ECHO) {
    s.hands[leader] = [];
    s.forfeit[leader] = true;
    s.played.push(ECHO);
    events.push({ type: "forfeit", seat: leader, card: ECHO });
    leader = nextSeat(s, leader);
  }
  s.trick = { leader, plays: [], leadSuit: null };
  s.turn = leader;
}

function participants(s: GameState): number {
  return s.forfeit.filter((f) => !f).length;
}

function finishRound(s: GameState, events: GameEvent[]): void {
  const n = s.config.numPlayers;
  const rows: RoundRow[] = [];
  for (let seat = 0; seat < n; seat++) {
    const bet = s.bets[seat] as number;
    const tricks = s.tricksWon[seat];
    const forfeit = s.forfeit[seat];
    const fulfilled = !forfeit && bet === tricks;
    const trickPoints = forfeit ? 0 : tricks;
    const bonus = fulfilled ? bonusFor(n) : 0;
    rows.push({ seat, bet, betCards: s.betCards[seat].slice(), tricks, fulfilled, forfeit, trickPoints, bonus, total: trickPoints + bonus });
    s.scores[seat] += trickPoints + bonus;
    if (fulfilled) s.fulfilled[seat]++;
    s.roundScores[seat].push(trickPoints + bonus);
    s.publicBets[seat] = bet;
  }
  const summary: RoundSummary = { round: s.round, trump: s.trump, rows, scores: s.scores.slice() };
  s.lastRound = summary;
  events.push({ type: "roundEnd", ...summary });
  s.trick = null;
  if (s.round >= ROUNDS - 1) {
    s.phase = "gameOver";
    const top = Math.max(...s.scores);
    let tied = s.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
    const bestF = Math.max(...tied.map((i) => s.fulfilled[i]));
    tied = tied.filter((i) => s.fulfilled[i] === bestF);
    s.winners = tied;
    events.push({ type: "gameOver", scores: s.scores.slice(), winners: tied.slice() });
  } else s.phase = "roundEnd";
}

/** Throws RuleError when `action` is not legal for `seat`. Never mutates. */
function validate(s: GameState, seat: number, action: Action): void {
  if (s.phase === "roundEnd" || s.phase === "gameOver") throw new RuleError("bad_phase", "no action is possible now");
  if (seat !== s.turn) throw new RuleError("not_your_turn", "not your turn");
  const n = s.config.numPlayers;
  if (action.type === "bet") {
    if (s.phase !== "bet") throw new RuleError("bad_phase", "betting is over");
    const k = betCardsFor(n);
    const cards = action.cards;
    if (!Array.isArray(cards) || cards.length !== k) throw new RuleError("bad_bet", `set aside exactly ${k} cards`);
    const seen = new Set<number>();
    for (const c of cards) {
      if (!isCard(c) || isSpecial(c)) throw new RuleError("bad_bet", "only suited cards can be set aside");
      if (seen.has(c) || !s.hands[seat].includes(c)) throw new RuleError("bad_bet", "card not in hand");
      seen.add(c);
    }
    return;
  }
  if (action.type !== "play") throw new RuleError("bad_action", "unknown action");
  if (s.phase !== "play" || !s.trick) throw new RuleError("bad_phase", "not the playing phase");
  const card = action.card;
  if (!isCard(card) || !s.hands[seat].includes(card)) throw new RuleError("bad_card", "card not in hand");
  const trick = s.trick;
  if (trick.plays.length === 0) {
    if (card === ECHO) throw new RuleError("bad_lead", "the Echo cannot lead");
    const ls = leadSuitOf(card, action.suit, s.trump);
    if (ls === null) throw new RuleError("bad_suit", "announce a valid lead suit");
    if (card !== 56 && card !== 59 && action.suit !== undefined) throw new RuleError("bad_suit", "no suit to announce");
    return;
  }
  if (!playableCards(s.hands[seat], trick.leadSuit).includes(card)) throw new RuleError("must_follow", "you must follow suit");
}

export function apply(state: GameState, seat: number, action: Action): ApplyResult {
  validate(state, seat, action);
  const s = clone(state);
  const events: GameEvent[] = [];
  s.version++;
  s.turnsThisRound++;
  const n = s.config.numPlayers;
  if (action.type === "bet") {
    const hand = s.hands[seat];
    const indices = action.cards.map((c) => hand.indexOf(c)).sort((a, b) => a - b);
    s.hands[seat] = hand.filter((c) => !action.cards.includes(c));
    s.betCards[seat] = sortHand(action.cards);
    s.bets[seat] = betValueOf(action.cards);
    events.push({ type: "bet", seat, count: action.cards.length, indices });
    const idx = s.betOrder.indexOf(seat) + 1;
    if (s.leaders.length > 0 && idx === s.leaders.length) {
      for (const l of s.leaders) s.publicBets[l] = s.bets[l];
      events.push({ type: "reveal", bets: s.leaders.map((l) => ({ seat: l, value: s.bets[l] as number })) });
    }
    if (idx >= n) {
      s.phase = "play";
      beginTrick(s, (s.dealer + 1) % n, events);
    } else s.turn = s.betOrder[idx];
    return { state: s, events };
  }
  const trick = s.trick as Trick;
  const hand = s.hands[seat];
  const handIndex = hand.indexOf(action.card);
  hand.splice(handIndex, 1);
  const play: TrickPlay = { seat, card: action.card };
  if (trick.plays.length === 0) {
    trick.leadSuit = leadSuitOf(action.card, action.suit, s.trump);
    if (action.card === 56 || action.card === 59) play.suit = action.suit;
  }
  else if (action.card < 56 && suitOf(action.card) !== trick.leadSuit && trick.leadSuit !== null) s.voids[seat][trick.leadSuit] = true;
  trick.plays.push(play);
  events.push({ type: "play", seat, card: action.card, ...(play.suit !== undefined ? { suit: play.suit } : {}), handIndex });
  if (trick.plays.length >= participants(s)) {
    const wi = trickWinnerIndex(trick.plays, trick.leadSuit as number, s.trump);
    const winner = trick.plays[wi].seat;
    s.tricksWon[winner]++;
    for (const p of trick.plays) s.played.push(p.card);
    s.trickNo++;
    events.push({ type: "trickEnd", winner, plays: trick.plays.map((p) => ({ ...p })), trickNo: s.trickNo });
    if (s.hands.every((h) => h.length === 0)) finishRound(s, events);
    else beginTrick(s, winner, events);
  } else {
    let nx = nextSeat(s, seat);
    while (s.forfeit[nx]) nx = nextSeat(s, nx);
    s.turn = nx;
  }
  return { state: s, events };
}

function combos(items: readonly number[], k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i <= items.length - (k - cur.length); i++) {
      cur.push(items[i]);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/** Every legal action for `seat` (empty when it is not their turn). Betting lists every combination, so it can be a few hundred. */
export function legalActions(state: GameState, seat: number): Action[] {
  if (seat !== state.turn) return [];
  if (state.phase === "bet") {
    const suited = state.hands[seat].filter((c) => !isSpecial(c));
    return combos(suited, betCardsFor(state.config.numPlayers)).map((cards) => ({ type: "bet" as const, cards }));
  }
  if (state.phase !== "play" || !state.trick) return [];
  return legalPlays(state.hands[seat], state.trick.plays.length === 0 ? null : state.trick.leadSuit, state.trump);
}

/** Legal play actions from a hand; leadSuit null = leading. */
export function legalPlays(hand: readonly number[], leadSuit: number | null, trump: number): Action[] {
  const out: Action[] = [];
  for (const card of playableCards(hand, leadSuit)) {
    if (leadSuit === null) for (const suit of leadAnnouncements(card, trump)) out.push(suit === undefined ? { type: "play", card } : { type: "play", card, suit });
    else out.push({ type: "play", card });
  }
  return out;
}

export function isLegal(state: GameState, seat: number, action: Action): boolean {
  try {
    validate(state, seat, action);
    return true;
  } catch {
    return false;
  }
}

/** Cards of a set-aside combination are suited: helper for the UI to show the resulting prediction. */
export function betValue(cards: readonly number[]): number {
  return betValueOf(cards);
}
