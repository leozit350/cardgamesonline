/** Hash routes of Bazaar Run. Every in-game link goes through these. */
export const GAME_ID = "bazaar-run";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (level: string) => `#/${GAME_ID}/solo?level=${level}`;
