import type { FlightView, GameState, PlayerView, SeatView } from "./types";
import { MODULES, MODULE_FX, type ModuleId } from "./data";
import { capOf, fameOf, friendshipOf, vpAll } from "./rules";

/**
 * What one seat (or a spectator, seat = null) may see. Hidden: the order and unseen contents of
 * the sector stacks, the reserve and mission decks, the opponent's modules during setup, and a
 * waiting pirate (only the opponent sees it, or the flyer whose sensor already showed it).
 */
export function viewFor(state: GameState, seat: number | null): PlayerView {
  const { vp, friend, hero } = vpAll(state.players);
  const seats: SeatView[] = state.players.map((p, i) => {
    const hide = state.phase === "setup" && i !== seat;
    const modules = {} as Record<ModuleId, number>;
    for (const m of MODULES) modules[m] = hide ? 0 : p.modules[m];
    return {
      seat: i,
      credits: p.credits,
      res: { ...p.res },
      tech: p.tech,
      hangar: { ...p.hangar },
      boosters: p.boosters.slice(),
      cannons: p.cannons.slice(),
      modules,
      modulesHidden: hide,
      setupDone: p.setupDone,
      colonies: p.colonies.slice(),
      stations: p.stations.slice(),
      missions: p.missions.slice(),
      pirates: p.pirates.slice(),
      friendship: friendshipOf(p),
      fame: fameOf(p),
      vp: vp[i],
      cap: capOf(p),
    };
  });
  let flight: FlightView | null = null;
  const f = state.flight;
  if (f) {
    const flyer = state.turn;
    const stack = state.sectors[f.sector];
    const nav = MODULE_FX.navigationPeek[state.players[flyer].modules.navigation] ?? 0;
    const peekN = seat === flyer && state.step === "navigate" ? Math.min(nav, stack.length) : 0;
    const peek: number[] = [];
    for (let i = 0; i < peekN; i++) peek.push(stack[stack.length - 1 - i]);
    if (seat === flyer && state.step !== "navigate") peek.push(...f.planned);
    // The opponent "reveals" the cards in the real game, so they see a waiting pirate; the flyer does not.
    const showPirate = f.pirate !== null && seat !== null && seat !== flyer;
    flight = {
      sector: f.sector,
      path: f.path.map((e) => ({ ...e })),
      revealed: f.revealed,
      speed: f.speed,
      actions: f.actions,
      maxActions: f.maxActions,
      piratePending: f.pirate !== null,
      pirate: showPirate ? f.pirate : null,
      locked: f.locked.slice(),
      peek,
      left: stack.length,
    };
  }
  return {
    viewer: seat,
    numPlayers: state.config.numPlayers,
    phase: state.phase,
    step: state.step,
    turn: state.turn,
    startSeat: state.startSeat,
    turnNo: state.turnNo,
    die: state.die,
    produceOptions: state.produceOptions.slice(),
    damage: state.damage ? { part: state.damage.part, options: state.damage.options.slice() } : null,
    sectors: state.sectors.map((st, i) => ({ size: st.length, known: state.known[i].slice() })),
    reserveSize: state.reserve.length,
    missionDeckSize: state.missionDeck.length,
    missions: state.missions.slice(),
    l2: { ...state.l2 },
    seats,
    flight,
    visited: state.visited.slice(),
    docked: state.docked,
    lastCombat: state.lastCombat ? { ...state.lastCombat } : null,
    friendHolder: friend,
    heroHolder: hero,
    winner: state.winner,
    version: state.version,
  };
}
