import { chooseBotAction, type Action, type BotLevel, type PlayerView } from "@cgo/bazaar-run-engine";
import { serveBot } from "../../../shared/botWorker";

serveBot<PlayerView, Action, BotLevel>((view, level, budgetMs) => chooseBotAction(view, level, Math.random, { budgetMs }));
