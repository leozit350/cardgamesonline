/** Hash routes of Star Traders. Every in-game link goes through these. */
export const GAME_ID = "star-traders";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (level: string) => `#/${GAME_ID}/solo?level=${level}`;
