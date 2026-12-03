import { chooseBotAction } from "@cgo/wolf-in-the-forest-engine";
import { serveBot } from "../../../shared/botWorker";

serveBot((view, level, budgetMs) => chooseBotAction(view, level, Math.random, { budgetMs }));
