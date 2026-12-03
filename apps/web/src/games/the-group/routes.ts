/** Hash routes of The Group. Every in-game link goes through these. */
export const GAME_ID = "the-group";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export interface SoloParams { n: number; level: string; mode: string; mission: number; target: number }
export const soloHash = (p: SoloParams) =>
  `#/${GAME_ID}/solo?n=${p.n}&level=${p.level}&mode=${p.mode}&mission=${p.mission}&target=${p.target}`;
