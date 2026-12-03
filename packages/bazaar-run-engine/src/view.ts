import type { BonusTier, Good, GameState, PlayerView, SeatView } from "./types";
import { BONUS_TIERS, GOODS } from "./playerCounts";
import { goodsScore, sealsToWin } from "./game";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const revealed = state.phase !== "play";
  const seats: SeatView[] = state.players.map((p, i) => {
    const show = (seat !== null && i === seat) || revealed;
    const bonusCounts = { 3: 0, 4: 0, 5: 0 } as Record<BonusTier, number>;
    for (const b of p.bonusTokens) bonusCounts[b.tier]++;
    const goodsTokens = {} as Record<Good, number[]>;
    for (const g of GOODS) goodsTokens[g] = p.goodsTokens[g].slice();
    return {
      seat: i,
      handCount: p.hand.length,
      hand: show ? p.hand.slice() : null,
      camels: p.camels,
      goodsTokens,
      goodsTotal: goodsScore(p),
      bonusCounts,
      bonusTokens: show ? p.bonusTokens.map((b) => ({ ...b })) : null,
      seals: p.seals,
      roundScores: p.roundScores.slice(),
    };
  });
  const discardCounts = { gems: 0, gold: 0, silver: 0, silk: 0, spice: 0, leather: 0 } as Record<Good, number>;
  for (const g of state.discard) discardCounts[g]++;
  const tokenStacks = {} as Record<Good, number[]>;
  for (const g of GOODS) tokenStacks[g] = state.tokenStacks[g].slice();
  const bonusRemaining = {} as Record<BonusTier, number>;
  for (const t of BONUS_TIERS) bonusRemaining[t] = state.bonusStacks[t].length;
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    sealsToWin: sealsToWin(state),
    round: state.round,
    phase: state.phase,
    startSeat: state.startSeat,
    turn: state.turn,
    market: state.market.slice(),
    deckSize: state.deck.length,
    discardCounts,
    tokenStacks,
    bonusRemaining,
    seats,
    roundWinner: state.roundWinner,
    lastRound: state.lastRound ? JSON.parse(JSON.stringify(state.lastRound)) : null,
    turnsThisRound: state.turnsThisRound,
    version: state.version,
  };
}
