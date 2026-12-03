import type { GameState, PlayerView, SeatView } from "./types";
import { clone } from "./clone";
import { targetScore } from "./game";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const seats: SeatView[] = state.players.map((p, i) => ({
    seat: i,
    handCount: p.hand.length,
    hand: seat !== null && i === seat ? p.hand.map((c) => ({ ...c })) : null,
    tricksWon: p.tricksWon,
    sevenPoints: p.sevenPoints,
    known: p.known.map((c) => ({ ...c })),
    score: p.score,
    roundScores: p.roundScores.slice(),
  }));
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    targetScore: targetScore(state),
    round: state.round,
    phase: state.phase,
    dealer: state.dealer,
    turn: state.turn,
    decree: { ...state.decree },
    pileSize: state.pile.length,
    seats,
    trick: state.trick ? clone(state.trick) : null,
    pending: state.pending ? { ...state.pending } : null,
    trickNo: state.trickNo,
    played: state.played.map((c) => ({ ...c })),
    lastTrick: state.lastTrick ? clone(state.lastTrick) : null,
    lastRound: state.lastRound ? clone(state.lastRound) : null,
    winner: state.winner,
    version: state.version,
  };
}
