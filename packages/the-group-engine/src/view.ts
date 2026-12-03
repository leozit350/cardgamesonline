import type { CommView, PlayerView, SeatView, SignalView, GameState } from "./types";
import { cardById } from "./rules";

export function viewFor(state: GameState, seat: number | null): PlayerView {
  const revealed = state.phase === "missionEnd";
  const played = new Set<number>();
  for (const t of state.tricks) for (const p of t.plays) played.add(p.card.id);
  for (const p of state.trick) played.add(p.card.id);
  const comms: CommView[] = state.comms.map((c) => ({ seat: c.seat, card: { ...c.card }, fact: c.fact, played: played.has(c.card.id) }));
  const seats: SeatView[] = state.hands.map((h, i) => {
    const show = (seat !== null && i === seat) || revealed;
    return {
      seat: i,
      handCount: h.length,
      hand: show ? h.map((c) => ({ ...c })) : null,
      commUsed: state.commUsed[i],
      communication: comms.find((c) => c.seat === i) ?? null,
      picked: !!state.signal && state.signal.picks[i] !== null,
    };
  });
  let signal: SignalView | null = null;
  if (state.signal) {
    const n = state.config.numPlayers;
    const mine = seat !== null ? state.signal.picks[seat] : null;
    const rec = seat !== null ? state.signal.received[seat] : null;
    signal = {
      step: state.signal.step,
      used: state.signal.used,
      calledBy: state.signal.calledBy,
      sent: mine !== null && mine !== undefined ? cardById(mine) : null,
      sentTo: mine !== null && mine !== undefined && seat !== null ? (seat + 1) % n : null,
      received: rec !== null && rec !== undefined ? cardById(rec) : null,
    };
  }
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    mode: state.config.mode,
    mission: state.mission,
    attempt: state.attempt,
    completed: state.completed,
    campaignComplete: state.campaignComplete,
    target: state.target,
    modifiers: state.modifiers.map((m) => ({ ...m })),
    phase: state.phase,
    captain: state.captain,
    turn: state.turn,
    leader: state.leader,
    totalTricks: state.totalTricks,
    tricks: state.tricks.map((t) => ({ ...t, plays: t.plays.map((p) => ({ ...p })) })),
    trick: state.trick.map((p) => ({ ...p })),
    seats,
    tasks: state.tasks.map((t) => ({ ...t })),
    comms,
    signal,
    result: state.result ? { ...state.result } : null,
    version: state.version,
  };
}
