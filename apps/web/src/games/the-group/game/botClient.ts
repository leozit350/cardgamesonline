import type { Action, BotLevelName, PlayerView } from "@cgo/the-group-engine";
import { BotRunner } from "../../../shared/botRunner";

export function makeBotRunner(): BotRunner<PlayerView, Action, BotLevelName> {
  return new BotRunner<PlayerView, Action, BotLevelName>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
}
