import type { GameState, PlayerView } from "./types";
import { NUM_CODES } from "./playerCounts";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const counts = new Array(NUM_CODES).fill(0);
  for (const c of state.discard) counts[c]++;
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    mode: state.config.mode,
    phase: state.phase,
    round: state.round,
    dealer: state.dealer,
    turn: state.turn,
    dir: state.dir,
    total: state.total,
    pending: state.pending,
    forced: state.forced,
    hand: seat !== null && state.hands[seat] ? state.hands[seat].slice() : null,
    seats: state.hands.map((h, i) => ({ seat: i, handCount: h.length, tokens: state.tokens[i], alive: state.alive[i] })),
    discardTop: state.discard.length ? state.discard[state.discard.length - 1] : null,
    discardCount: state.discard.length,
    deckCount: state.deck.length,
    discardCounts: counts,
    recent: state.recent.map((r) => ({ ...r })),
    lastBust: state.lastBust ? { ...state.lastBust } : null,
    winner: state.winner,
    turnsThisRound: state.turnsThisRound,
    moves: state.moves,
    version: state.version,
  };
}
