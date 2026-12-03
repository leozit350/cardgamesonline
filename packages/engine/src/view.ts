import type { GameState, PlayerView, SeatView } from "./types";
import { clone } from "./clone";
import { PLAYER_COUNT_RULES } from "./playerCounts";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const seats: SeatView[] = state.players.map((p, i) => {
    const own = seat !== null && i === seat;
    return {
      seat: i,
      handSize: p.hand.length,
      hand: own ? clone(p.hand) : null,
      opponentSlots: own ? null : p.hand.map((h, k) => ({ known: p.handPublic[k] ? clone(h) : null })),
      captured: p.captured,
      scoutTokens: p.scoutTokens,
      scoutShowAvailable: p.scoutShowAvailable,
      scoutShowUses: p.scoutShowUses,
      scoutChips: p.scoutChips,
      flipDecided: p.flipDecided,
      roundScores: p.roundScores.slice(),
      total: p.roundScores.reduce((a, b) => a + b, 0),
    };
  });
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    limitedScouts: PLAYER_COUNT_RULES[state.config.numPlayers].scoutChips !== undefined,
    round: state.round,
    totalRounds: state.totalRounds,
    phase: state.phase,
    startSeat: state.startSeat,
    turn: state.turn,
    active: state.active ? clone(state.active) : null,
    seats,
    roundEnder: state.roundEnder,
    version: state.version,
    ...(state.capturedIds ? { capturedIds: state.capturedIds.slice() } : {}),
  };
}
