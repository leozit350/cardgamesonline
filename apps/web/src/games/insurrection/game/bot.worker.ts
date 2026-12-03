import { chooseBotAction, type BotLevel, type PlayerView } from "@cgo/insurrection-engine";
import { serveBot } from "../../../shared/botWorker";

serveBot<PlayerView, ReturnType<typeof chooseBotAction>, BotLevel>((view, level, budgetMs) => chooseBotAction(view, level, Math.random, { budgetMs }));
