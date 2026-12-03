import type { ActionKind, Role } from "./types";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "RuleError";
  }
}

/** The five roles of the court. */
export const TREASURER = 0; // Tax: +3 coins; blocks Foreign Aid
export const INFILTRATOR = 1; // Assassinate: pay 3, target loses influence
export const CORSAIR = 2; // Steal up to 2 coins; blocks Steal
export const ENVOY = 3; // Exchange cards; blocks Steal
export const SENTINEL = 4; // Blocks Assassinate
export const NUM_ROLES = 5;
export const COPIES = 3;
export const DECK_SIZE = NUM_ROLES * COPIES;
export const ROLE_NAMES = ["Treasurer", "Infiltrator", "Corsair", "Envoy", "Sentinel"] as const;

/** Length of a response window in ms (server timer; the client shows a countdown). */
export const WINDOW_MS = 8000;

export const OVERTHROW_COST = 7;
export const ASSASSINATE_COST = 3;
export const FORCED_OVERTHROW_AT = 10;

export interface ActionInfo {
  kind: ActionKind;
  /** Role claimed by the actor, if any (claims may be challenged). */
  claim: Role | null;
  cost: number;
  needsTarget: boolean;
  /** Roles that can block it. */
  blockers: readonly Role[];
  /** Only the target may block (otherwise any other living player may). */
  targetBlocksOnly: boolean;
  label: string;
}

export const ACTIONS: Record<ActionKind, ActionInfo> = {
  income: { kind: "income", claim: null, cost: 0, needsTarget: false, blockers: [], targetBlocksOnly: false, label: "Income" },
  aid: { kind: "aid", claim: null, cost: 0, needsTarget: false, blockers: [TREASURER], targetBlocksOnly: false, label: "Foreign Aid" },
  overthrow: { kind: "overthrow", claim: null, cost: OVERTHROW_COST, needsTarget: true, blockers: [], targetBlocksOnly: false, label: "Overthrow" },
  tax: { kind: "tax", claim: TREASURER, cost: 0, needsTarget: false, blockers: [], targetBlocksOnly: false, label: "Tax" },
  assassinate: { kind: "assassinate", claim: INFILTRATOR, cost: ASSASSINATE_COST, needsTarget: true, blockers: [SENTINEL], targetBlocksOnly: true, label: "Assassinate" },
  steal: { kind: "steal", claim: CORSAIR, cost: 0, needsTarget: true, blockers: [CORSAIR, ENVOY], targetBlocksOnly: true, label: "Steal" },
  exchange: { kind: "exchange", claim: ENVOY, cost: 0, needsTarget: false, blockers: [], targetBlocksOnly: false, label: "Exchange" },
};

export const ACTION_KINDS = Object.keys(ACTIONS) as ActionKind[];

export function fullDeck(): Role[] {
  const d: Role[] = [];
  for (let r = 0; r < NUM_ROLES; r++) for (let i = 0; i < COPIES; i++) d.push(r);
  return d;
}
