import { chooseBotAction, type Action, type BotLevelName, type PlayerView } from "@cgo/the-group-engine";
import { serveBot } from "../../../shared/botWorker";

serveBot<PlayerView, Action, BotLevelName>((view, level, budgetMs) => chooseBotAction(view, level, Math.random, { budgetMs }));
