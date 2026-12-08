import type { GameState, PlayerView, SeatView } from "./types";
import { clone } from "./clone";
import { rulesFor } from "./playerCounts";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const seats: SeatView[] = state.players.map((p, i) => ({
    seat: i,
    handCount: p.hand.length,
    hand: seat !== null && i === seat ? p.hand.slice() : null,
    discarded: p.setAside !== null,
    setAside: seat !== null && i === seat ? p.setAside : null,
    prediction: p.prediction,
    tricksWon: p.tricksWon,
    markers: p.markers.slice(),
    score: p.score,
    roundScores: p.roundScores.slice(),
  }));
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    round: state.round,
    rounds: state.config.numPlayers,
    phase: state.phase,
    startPlayer: state.startPlayer,
    turn: state.turn,
    board: clone(state.board),
    centreRevealed: state.centreRevealed.slice(),
    seats,
    trick: state.trick ? clone(state.trick) : null,
    trickNo: state.trickNo,
    tricksPerRound: rulesFor(state.config.numPlayers).tricks,
    lastTrick: state.lastTrick ? clone(state.lastTrick) : null,
    paradox: state.paradox ? clone(state.paradox) : null,
    lastRound: state.lastRound ? clone(state.lastRound) : null,
    winners: state.winners ? state.winners.slice() : null,
    version: state.version,
  };
}
