// STUB — being implemented by the engine task. Signatures are the contract (see docs/DESIGN.md).
import type { Action, ApplyResult, Card, GameConfig, GameState, HeldCard, PlayerView, ShowKind } from "./types";
export * from "./types";
export * from "./protocol";

export class RuleError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code); }
}
export type BotLevel = "easy" | "normal" | "hard";
const todo = (): never => { throw new Error("engine not implemented yet"); };
export function makeDeck(): Card[] { return todo(); }
export function createGame(_c: GameConfig): ApplyResult { return todo(); }
export function applyAction(_s: GameState, _seat: number, _a: Action): ApplyResult { return todo(); }
export function startNextRound(_s: GameState): ApplyResult { return todo(); }
export function legalActions(_s: GameState, _seat: number): Action[] { return todo(); }
export function isLegal(_s: GameState, _seat: number, _a: Action): boolean { return todo(); }
export function classifyShow(_c: HeldCard[]): ShowKind | null { return todo(); }
export function beats(_n: HeldCard[], _c: HeldCard[] | null): boolean { return todo(); }
export function viewFor(_s: GameState, _seat: number | null): PlayerView { return todo(); }
export function totals(_s: GameState): number[] { return todo(); }
export function chooseBotAction(_v: PlayerView, _l: BotLevel, _r?: () => number): Action { return todo(); }
export function mulberry32(_seed: number): () => number { return todo(); }
