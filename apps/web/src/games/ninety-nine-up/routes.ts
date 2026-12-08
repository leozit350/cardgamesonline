/** Hash routes of Ninety-Nine Up. Every in-game link goes through these. */
export const GAME_ID = "ninety-nine-up";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (n: number, level: string, mode: string) => `#/${GAME_ID}/solo?n=${n}&level=${level}&mode=${mode}`;
