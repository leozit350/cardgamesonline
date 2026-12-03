// Worker-side half of BotRunner. A game's bot.worker.ts is just:
//   import { chooseBotAction } from "@cgo/<game>-engine";
//   import { serveBot } from "../../../shared/botWorker";
//   serveBot((view, level, budgetMs) => chooseBotAction(view, level, Math.random, { budgetMs }));
import type { BotJob, BotReply } from "./botRunner";

export function serveBot<V, A, L>(choose: (view: V, level: L, budgetMs: number) => A) {
  const scope = self as unknown as { onmessage: ((e: MessageEvent<BotJob<V, L>>) => void) | null; postMessage: (m: BotReply<A>) => void };
  scope.onmessage = (e) => {
    const { id, view, level, budgetMs } = e.data;
    try { scope.postMessage({ id, action: choose(view, level, budgetMs) }); }
    catch (err) { scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) }); }
  };
}
