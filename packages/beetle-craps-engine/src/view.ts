import type { GameState, PlayerView, SeatView, TransitView } from "./types";
import { holderOf } from "./rules";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const seats: SeatView[] = state.hands.map((h, i) => ({
    seat: i,
    handCount: h.length,
    hand: seat !== null && i === seat ? h.slice() : null,
    row: state.rows[i].slice(),
  }));
  let transit: TransitView | null = null;
  const t = state.transit;
  if (t) {
    const chain = t.chain.map((c) => ({ ...c }));
    transit = {
      // Only the seats that have looked at the card know what it is.
      card: seat !== null && t.seen.includes(seat) ? t.card : null,
      receiver: t.receiver,
      holder: holderOf(t.chain),
      origin: t.chain[0].from,
      claim: t.chain[t.chain.length - 1].claim,
      seen: t.seen.slice(),
      peeked: t.peeked,
      chain,
    };
  }
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    phase: state.phase,
    turn: state.turn,
    seats,
    transit,
    history: state.history.map((r) => ({ ...r, chain: r.chain.map((c) => ({ ...c })) })),
    loser: state.loser,
    loseReason: state.loseReason,
    moves: state.moves,
    version: state.version,
  };
}
