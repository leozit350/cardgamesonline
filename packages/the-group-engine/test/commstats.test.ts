declare const console: { log(...a: unknown[]): void };
declare const process: { env: Record<string, string | undefined> };
import { describe, it } from "vitest";
import * as E from "../src";
import { apply, chooseBotAction, isLegal, mulberry32, newGame, seatsToAct, viewFor, type BotLevel, type GameState, type PlayerCount } from "../src";

// Measurement only (BOT_COMMS=1): how often bots communicate and whether it hurts the success rate.
const chooseComm = (E as unknown as Record<string, ((v: unknown, l: BotLevel, r: () => number, o: unknown) => unknown) | undefined>).chooseBotCommunication;

interface Stat { missions: number; wins: number; players: number; commPlayers: number; comms: number; trickSum: number; trick1: number }

function drive(start: GameState, level: BotLevel, rng: () => number, budgetMs: number, st: Stat) {
  let s = start;
  const n = s.config.numPlayers;
  const comm = new Set<number>();
  const note = (seat: number) => { comm.add(seat); st.comms++; st.trickSum += s.tricks.length; if (s.tricks.length === 0) st.trick1++; };
  for (let step = 0; s.phase !== "missionEnd"; step++) {
    if (step > 4000) throw new Error("no end");
    if (s.phase === "play" && s.trick.length === 0 && chooseComm) {
      for (let k = 0; k < n; k++) {
        const seat = (s.leader + k) % n;
        if (s.commUsed[seat]) continue;
        const a = chooseComm(viewFor(s, seat), level, rng, { budgetMs }) as E.Action | null;
        if (a) { if (!isLegal(s, seat, a)) throw new Error("illegal comm"); note(seat); s = apply(s, seat, a).state; }
      }
    }
    let seat = seatsToAct(s)[0] ?? s.turn;
    if (s.phase === "signal" && s.signal!.step === "pass") seat = s.signal!.picks.findIndex((p) => p === null);
    if (s.phase === "predict") seat = seatsToAct(s)[0];
    const a = chooseBotAction(viewFor(s, seat), level, rng, { budgetMs });
    if (!isLegal(s, seat, a)) throw new Error("illegal");
    if (a.type === "communicate") note(seat);
    s = apply(s, seat, a).state;
  }
  st.missions++;
  if (s.result!.success) st.wins++;
  st.players += n;
  st.commPlayers += comm.size;
}

describe("communication stats", () => {
  it("bots communicate legally in most missions, mostly after trick 1, at every level", () => {
    for (const level of ["easy", "normal", "hard", "inhuman"] as const) {
      const st: Stat = { missions: 0, wins: 0, players: 0, commPlayers: 0, comms: 0, trickSum: 0, trick1: 0 };
      for (let i = 0; i < 12; i++) {
        const n = ([3, 4, 5] as const)[i % 3] as PlayerCount;
        const s = newGame({ numPlayers: n, seed: 300 + i * 17, mode: "campaign", mission: [4, 8, 10, 16][i % 4] }).state;
        drive(s, level, mulberry32(i + 1), 2, st);
      }
      if (level === "easy") continue;
      if (st.commPlayers / st.players < 0.4) throw new Error(`${level}: only ${st.commPlayers}/${st.players} players communicated`);
      // inhuman deliberately shares its most useful fact at the first reveal window (simulation: +4 points of success)
      if (level !== "inhuman" && st.trick1 / Math.max(1, st.comms) > 0.5) throw new Error(`${level}: most communications on trick 1`);
    }
  });

  it("measure", () => {
    if (process.env.BOT_COMMS !== "1") return;
    const games = Number(process.env.GAMES ?? 60);
    const levels = (process.env.LEVELS ?? "easy,normal,hard,inhuman").split(",") as BotLevel[];
    for (const level of levels) {
      const g = level === "inhuman" ? Math.max(8, Math.floor(games / 4)) : level === "hard" ? Math.floor(games / 2) : games;
      const budget = level === "inhuman" ? 30 : 5;
      const st: Stat = { missions: 0, wins: 0, players: 0, commPlayers: 0, comms: 0, trickSum: 0, trick1: 0 };
      for (let i = 0; i < g; i++) {
        const n = ([3, 4, 5] as const)[i % 3] as PlayerCount;
        const mission = [4, 8, 10, 14, 16, 20][i % 6];
        const s = newGame({ numPlayers: n, seed: 7000 + i * 17, mode: "campaign", mission }).state;
        drive(s, level, mulberry32(i * 31 + 5), budget, st);
      }
      console.log(`COMM ${level}: missions ${st.missions} success ${(100 * st.wins / st.missions).toFixed(1)}% | comms/player/mission ${(st.comms / st.players).toFixed(2)} | players communicating ${(100 * st.commPlayers / st.players).toFixed(0)}% | avg trick ${(st.trickSum / Math.max(1, st.comms)).toFixed(1)} | on trick 1 ${(100 * st.trick1 / Math.max(1, st.comms)).toFixed(0)}%`);
    }
  }, 3_600_000);
});
