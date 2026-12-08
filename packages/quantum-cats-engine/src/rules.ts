import type { Board, ColourIdx, TrickPlay } from "./types";
import { BLOCKED, EMPTY, NEUTRAL } from "./types";
import { BOARD_COLS, COLOURS, COPIES, RED } from "./playerCounts";

export class RuleError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface Move {
  card: number;
  colour: ColourIdx;
}

/** A fresh board: columns for numbers not in play are blocked. */
export function emptyBoard(maxNumber: number): Board {
  return COLOURS.map(() => Array.from({ length: BOARD_COLS }, (_, i) => (i < maxNumber ? EMPTY : BLOCKED)));
}

/** The deck: COPIES of each number 1..maxNumber. */
export function deckFor(maxNumber: number): number[] {
  const out: number[] = [];
  for (let n = 1; n <= maxNumber; n++) for (let k = 0; k < COPIES; k++) out.push(n);
  return out;
}

/** 2 players: neutral tokens for the revealed centre cards (green, then yellow for a duplicate, then blue). */
export function placeNeutral(board: Board, revealed: readonly number[]): void {
  const rows: ColourIdx[] = [3, 2, 1];
  const seen = new Map<number, number>();
  for (const n of revealed) {
    const k = seen.get(n) ?? 0;
    seen.set(n, k + 1);
    if (k < rows.length) board[rows[k]][n - 1] = NEUTRAL;
  }
}

/** Has any token been placed in the red row? */
export function redOpen(board: Board): boolean {
  return board[RED].some((v) => v >= 0 || v === NEUTRAL);
}

export function isValidColour(c: unknown): c is ColourIdx {
  return c === 0 || c === 1 || c === 2 || c === 3;
}

/** Space empty and marker still available. */
export function canDeclare(board: Board, markers: readonly boolean[], card: number, colour: ColourIdx): boolean {
  return markers[colour] && board[colour][card - 1] === EMPTY;
}

/**
 * Every legal (card, colour) for a player. `leading` applies the red-lead restriction: a leader may
 * declare red only once the red row has a token, or when no other colour is possible with any card.
 */
export function legalMoves(board: Board, markers: readonly boolean[], hand: readonly number[], leading: boolean): Move[] {
  const out: Move[] = [];
  const cards = [...new Set(hand)].sort((a, b) => a - b);
  for (const card of cards) for (let c = 0; c < 4; c++) if (canDeclare(board, markers, card, c as ColourIdx)) out.push({ card, colour: c as ColourIdx });
  if (leading && !redOpen(board)) {
    const nonRed = out.filter((m) => m.colour !== RED);
    if (nonRed.length > 0) return nonRed;
  }
  return out;
}

/** Why a declaration is illegal, or null when it is legal. */
export function whyIllegal(board: Board, markers: readonly boolean[], hand: readonly number[], leading: boolean, card: number, colour: ColourIdx): string | null {
  if (!hand.includes(card)) return "You do not hold that card.";
  if (board[colour][card - 1] === BLOCKED) return "That space is not in play.";
  if (board[colour][card - 1] !== EMPTY) return `${cap(COLOURS[colour])} ${card} is already on the board.`;
  if (!markers[colour]) return `You lost your ${COLOURS[colour]} marker this round.`;
  if (!legalMoves(board, markers, hand, leading).some((m) => m.card === card && m.colour === colour)) return "You may not lead red until red has been played (unless you have no other choice).";
  return null;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Index into `plays` of the winner: highest red if any red was declared, else highest of the led colour. */
export function trickWinner(plays: readonly TrickPlay[]): number {
  const anyRed = plays.some((p) => p.colour === RED);
  const target = anyRed ? RED : plays[0].colour;
  let best = -1;
  for (let i = 0; i < plays.length; i++) {
    if (plays[i].colour !== target) continue;
    if (best < 0 || plays[i].card > plays[best].card) best = i;
  }
  return best;
}

/** Size of the largest orthogonally connected group of `seat`'s tokens. */
export function largestGroup(board: Board, seat: number): number {
  const R = board.length, C = board[0].length;
  const seen = board.map((r) => r.map(() => false));
  let best = 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (seen[r][c] || board[r][c] !== seat) continue;
    let size = 0;
    const stack: [number, number][] = [[r, c]];
    seen[r][c] = true;
    while (stack.length) {
      const [y, x] = stack.pop()!;
      size++;
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ny = y + dy, nx = x + dx;
        if (ny < 0 || nx < 0 || ny >= R || nx >= C || seen[ny][nx] || board[ny][nx] !== seat) continue;
        seen[ny][nx] = true;
        stack.push([ny, nx]);
      }
    }
    if (size > best) best = size;
  }
  return best;
}
