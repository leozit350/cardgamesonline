import type { Action, BotLevel, PlayerView } from "@pnp/engine";
import { BotRunner } from "../../../shared/botRunner";

export const makeBotRunner = () => new BotRunner<PlayerView, Action, BotLevel>(() => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }));
