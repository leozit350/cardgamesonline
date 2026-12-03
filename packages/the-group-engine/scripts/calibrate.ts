// Difficulty calibration: plays each task alone (taken by the seat whose hand suits it best) with normal bots and
// maps the observed success rate onto the 1-6 scale. Usage (bundled with esbuild, see DESIGN.md):
//   node calibrate.mjs <n> <games> <part> <parts>   -> prints "id success%" lines
declare const process: { argv: string[] };
declare const console: { log(...a: unknown[]): void };
import { apply, chooseBotAction, mulberry32, newGame, seatsToAct, viewFor } from "../src/index";
import { CATALOG_ENTRIES } from "../src/catalog";
import { dealIsDead, isCaptainBarred, specFits } from "../src/tasks";
import { handFit } from "../src/taskAi";
import type { GameState, TaskInstance } from "../src/types";

const n = Number(process.argv[2]) as 3 | 4 | 5;
const games = Number(process.argv[3] ?? 60);
const part = Number(process.argv[4] ?? 0);
const parts = Number(process.argv[5] ?? 1);

function playOne(entryIdx: number, g: number): boolean {
  const e = CATALOG_ENTRIES[entryIdx];
  for (let tries = 0; tries < 50; tries++) {
    const seed = 100000 + entryIdx * 7919 + g * 104729 + tries * 31;
    const base = newGame({ numPlayers: n, seed, mode: "free", mission: 1, targetDifficulty: 1 }).state;
    if (dealIsDead([e.spec], base.hands)) continue;
    // owner: best-suited seat that may take it
    let owner = -1, bestFit = -Infinity;
    const rnd = mulberry32(seed);
    for (let s = 0; s < n; s++) {
      if (s === base.captain && isCaptainBarred(e.spec)) continue;
      const f = handFit(e.spec, base.hands[s], n, s === base.captain) + rnd() * 0.05;
      if (f > bestFit) { bestFit = f; owner = s; }
    }
    const inst: TaskInstance = { id: e.id, owner, status: "pending", ...(e.spec.kind === "predict" ? { prediction: null } : {}) };
    let s: GameState = { ...base, tasks: [inst], phase: "signal", signal: { step: "vote", votes: Array(n).fill(null), direction: null, used: false, picks: Array(n).fill(null), received: Array(n).fill(null) }, turn: base.captain };
    const rng = mulberry32(seed ^ 0x9e3779b9);
    for (let step = 0; s.phase !== "missionEnd" && step < 2000; step++) {
      const seat = seatsToAct(s)[0];
      const act = chooseBotAction(viewFor(s, seat), "normal", rng);
      s = apply(s, seat, act).state;
    }
    return !!s.result?.success;
  }
  return false;
}

for (let i = part; i < CATALOG_ENTRIES.length; i += parts) {
  const e = CATALOG_ENTRIES[i];
  if (e.counts && !e.counts.includes(n)) continue;
  if (!specFits(e.spec, Math.floor(40 / n))) { console.log(`${e.id} ${n} -1`); continue; }
  let w = 0;
  for (let g = 0; g < games; g++) if (playOne(i, g)) w++;
  console.log(`${e.id} ${n} ${((100 * w) / games).toFixed(1)}`);
}
