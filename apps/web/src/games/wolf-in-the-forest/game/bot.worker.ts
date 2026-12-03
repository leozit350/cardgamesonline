import { chooseBotAction, type BotLevel, type PlayerView } from "@cgo/wolf-in-the-forest-engine";
import { serveBot } from "../../../shared/botWorker";

serveBot((view: PlayerView, level: BotLevel, budgetMs: number) => chooseBotAction(view, level, Math.random, { budgetMs }));
