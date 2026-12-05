declare const process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } };
import { describe, expect, it } from "vitest";
import { chooseBotAction, isLegal, mulberry32, viewFor, type BotLevel } from "../src";
import { SCENARIOS, buildScenario, labelMoves } from "./scenarios";

const BUDGET: Record<BotLevel, number> = { easy: 2, normal: 2, hard: 100, inhuman: 600 };

function check(level: BotLevel, seeds = 1) {
  const rows: { name: string; ok: number; picks: string; good: string }[] = [];
  for (const sc of SCENARIOS) {
    const s = buildScenario(sc);
    const lab = labelMoves(s);
    const best = Math.max(...lab.map((l) => l.win));
    const good = lab.filter((l) => l.win >= best - 0.05).map((l) => `${l.card.suit[0]}${l.card.value}`);
    let ok = 0;
    const picks: string[] = [];
    for (let k = 0; k < seeds; k++) {
      const a = chooseBotAction(viewFor(s, s.turn), level, mulberry32(k + 1), { budgetMs: BUDGET[level] });
      expect(a.type).toBe("play");
      if (a.type !== "play") continue;
      expect(isLegal(s, s.turn, a)).toBe(true);
      const c = lab.find((l) => l.card.id === a.cardId)!;
      picks.push(`${c.card.suit[0]}${c.card.value}`);
      if (c.win >= best - 0.05) ok++;
    }
    rows.push({ name: sc.name, ok, picks: picks.join(","), good: good.join("/") + ` (best ${best.toFixed(2)}, all ${lab.map((l) => l.card.suit[0] + l.card.value + ":" + l.win.toFixed(2)).join(" ")})` });
  }
  return rows;
}

describe("endgame scenarios", () => {
  it("labels discriminate (the position is not trivial) and are winnable", () => {
    for (const sc of SCENARIOS) {
      const lab = labelMoves(buildScenario(sc));
      const best = Math.max(...lab.map((l) => l.win));
      expect(best, sc.name).toBeGreaterThan(0);
      expect(lab.some((l) => l.win < best - 0.05), sc.name + " is not discriminating").toBe(true);
    }
  }, 120000);
  for (const level of ["easy", "normal", "hard", "inhuman"] as BotLevel[]) {
    const on = level === "normal" || level === "hard" ? true : !!process.env.GROUP_SCEN_ALL;
    (on ? it : it.skip)(`${level} bot finds the right play`, () => {
      const rows = check(level, level === "easy" ? 5 : 1);
      if (process.env.GROUP_SCEN_REPORT) for (const r of rows) process.stderr.write(`${level.padEnd(8)} ${r.ok > 0 && r.ok === r.picks.split(",").length ? "PASS" : "FAIL"} ${r.name} | picks ${r.picks} | good ${r.good}\n`);
      if (level === "easy") return; // easy only has to be legal (reported above)
      const bad = rows.filter((r) => r.ok < r.picks.split(",").length).map((r) => r.name);
      expect(bad).toEqual([]);
    }, 600000);
  }
});
