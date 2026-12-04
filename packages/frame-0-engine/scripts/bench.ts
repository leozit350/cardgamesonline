// Head-to-head benchmark (not part of CI). Usage:
//   node bench.mjs <n> <A> <B> <firstDeal> <deals> [budgetScale]
// A/B in {new, v1, hard, normal}; each deal is played twice with the seat pattern swapped (paired, seat balanced).
// Prints one JSON line: wins/scores for A, plus decision-time stats for the search bots.
import { apply, chooseBotAction, mulberry32, newGame, nextRound, totals, viewFor } from "../src";
import type { Action, PlayerCount, PlayerView } from "../src";
import { TUNE } from "../src/botInhuman";
import { chooseInhumanV1 } from "../src/botInhumanV1";

declare const process: { env: Record<string, string | undefined>; argv: string[]; stdout: { write(s: string): void } };
const [nStr, A, B, firstStr, dealsStr, scaleStr] = process.argv.slice(2);
const n = Number(nStr) as PlayerCount;
const scale = Number(scaleStr ?? 1);
if (process.env.TUNE) Object.assign(TUNE, JSON.parse(process.env.TUNE));
const BUDGET = { new: 1200, v1: 1200 } as Record<string, number>;

const times: Record<string, number[]> = {};
function decide(kind: string, v: PlayerView, rng: () => number): Action {
  const t = performance.now();
  let a: Action;
  if (kind === "v1") a = chooseInhumanV1(v, rng, { budgetMs: BUDGET.v1 * scale });
  else if (kind === "new" || kind === "newr" || kind === "newh" || kind === "newp") a = chooseBotAction(v, "inhuman", rng, { budgetMs: BUDGET.new * scale, mode: kind === "newr" ? "rollout" : kind === "newp" ? "prob" : kind === "newh" ? "hybrid" : undefined } as never);
  else a = chooseBotAction(v, kind as "hard" | "normal", rng, {});
  (times[kind] ??= []).push(performance.now() - t);
  return a;
}

function play(seed: number, kinds: string[]) {
  let { state } = newGame({ numPlayers: n, seed });
  const rng = mulberry32(seed * 7 + 1);
  let steps = 0;
  while (state.phase !== "gameOver") {
    if (++steps > 200000) throw new Error("no termination");
    if (state.phase === "roundEnd") { state = nextRound(state).state; continue; }
    const seat = state.turn;
    state = apply(state, seat, decide(kinds[seat], viewFor(state, seat), rng)).state;
  }
  return totals(state);
}

let aWin = 0, games = 0, aScore = 0, bScore = 0, aCnt = 0, bCnt = 0;
const first = Number(firstStr), deals = Number(dealsStr);
for (let d = first; d < first + deals; d++) {
  for (const flip of [0, 1]) {
    const kinds = Array.from({ length: n }, (_, k) => ((k + flip) % 2 === 0 ? A : B));
    const t = play(10000 + d, kinds);
    const max = Math.max(...t);
    const winners = t.map((x, k) => (x === max ? k : -1)).filter((k) => k >= 0);
    games++;
    for (const k of winners) if (kinds[k] === A) aWin += 1 / winners.length;
    t.forEach((x, k) => { if (kinds[k] === A) { aScore += x; aCnt++; } else { bScore += x; bCnt++; } });
  }
}
const stat = (a: number[] = []) => { const s = a.slice().sort((x, y) => x - y); return { n: s.length, mean: s.reduce((x, y) => x + y, 0) / (s.length || 1), p99: s[Math.floor(s.length * 0.99)] ?? 0, max: s[s.length - 1] ?? 0 }; };
process.stdout.write(JSON.stringify({ n, A, B, first, deals, games, aWin, aScore, aCnt, bScore, bCnt, tA: stat(times[A]), tB: stat(times[B]) }) + "\n");
