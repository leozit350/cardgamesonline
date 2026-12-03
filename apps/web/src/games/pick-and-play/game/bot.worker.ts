import { chooseBotAction, type BotLevel, type PlayerView } from "@pnp/engine";
import { serveBot } from "../../../shared/botWorker";

serveBot((view: PlayerView, level: BotLevel, budgetMs: number) => chooseBotAction(view, level, Math.random, { budgetMs }));
