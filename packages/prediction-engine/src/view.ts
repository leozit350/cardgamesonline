import type { GameState, PlayerView, SeatView } from "./types";
import { betCardsFor, bonusFor, ROUNDS } from "./playerCounts";
import { tricksInRound } from "./game";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const over = state.phase === "roundEnd" || state.phase === "gameOver";
  const seats: SeatView[] = state.hands.map((h, i) => {
    const own = seat !== null && i === seat;
    const bet = own || over ? state.bets[i] : state.publicBets[i];
    return {
      seat: i,
      handCount: h.length,
      hand: own ? h.slice() : null,
      betDone: state.bets[i] !== null,
      bet: bet ?? null,
      betCards: own || over ? state.betCards[i].slice() : null,
      tricksWon: state.tricksWon[i],
      forfeit: state.forfeit[i],
      score: state.scores[i],
      fulfilled: state.fulfilled[i],
      roundScores: state.roundScores[i].slice(),
    };
  });
  const n = state.config.numPlayers;
  return {
    viewer: seat,
    numPlayers: n,
    rounds: ROUNDS,
    round: state.round,
    phase: state.phase,
    dealer: state.dealer,
    trump: state.trump,
    turn: state.turn,
    betCount: betCardsFor(n),
    bonus: bonusFor(n),
    betOrder: state.betOrder.slice(),
    leaders: state.leaders.slice(),
    seats,
    trick: state.trick ? { leader: state.trick.leader, leadSuit: state.trick.leadSuit, plays: state.trick.plays.map((p) => ({ ...p })) } : null,
    trickNo: state.trickNo,
    tricksTotal: tricksInRound(n),
    voids: state.voids.map((r) => r.slice()),
    played: state.played.slice(),
    lastRound: state.lastRound ? JSON.parse(JSON.stringify(state.lastRound)) : null,
    winners: state.winners ? state.winners.slice() : null,
    turnsThisRound: state.turnsThisRound,
    version: state.version,
  };
}
