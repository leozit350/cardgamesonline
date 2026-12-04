import type { GameState, PlayerView, SeatView } from "./types";
import { TARGET_SCORE } from "./playerCounts";

const RECENT_DISCARDS = 8;

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const revealed = state.phase !== "play";
  const seats: SeatView[] = state.players.map((p, i) => {
    const own = seat !== null && i === seat;
    const showFrame = own || revealed;
    return {
      seat: i,
      frame: showFrame ? p.frame.slice() : null,
      known: p.shown ? p.shown.slice() : Array<number | null>(p.frame.length).fill(null),
      roundScores: p.roundScores.slice(),
      total: p.roundScores.reduce((a, b) => a + b, 0),
    };
  });
  const d = state.drawn;
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    targetScore: state.config.targetScore ?? TARGET_SCORE,
    round: state.round,
    phase: state.phase,
    startSeat: state.startSeat,
    turn: state.turn,
    step: state.step,
    drawn: d ? { from: d.from, card: d.from === "discard" || (seat !== null && seat === state.turn) ? d.card : null } : null,
    deckSize: state.deck.length,
    discardTop: state.discard.length > 0 ? state.discard[state.discard.length - 1] : null,
    discardCount: state.discard.length,
    recentDiscards: state.discard.slice(-RECENT_DISCARDS),
    discardPile: state.discard.slice(),
    ...(state.deckFlipped ? { flippedDeck: state.deck.slice().reverse() } : {}),
    seats,
    roundWinner: state.roundWinner,
    turnsThisRound: state.turnsThisRound,
    version: state.version,
  };
}
