/** Hash routes of The Wolf in the Woods. Every in-game link goes through these. */
export const GAME_ID = "wolf-in-the-woods";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (level: string) => `#/${GAME_ID}/solo?level=${level}`;
