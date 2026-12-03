/** Hash routes of Prediction. Every in-game link goes through these. */
export const GAME_ID = "prediction";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (level: string, n: number, levels?: string[]) => `#/${GAME_ID}/solo?n=${n}&level=${level}${levels && levels.length ? `&levels=${levels.join(",")}` : ""}`;
