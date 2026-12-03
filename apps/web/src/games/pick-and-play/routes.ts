/** Hash routes of Pick & Play. Every in-game link goes through these. */
export const GAME_ID = "pick-and-play";
export const HOME = `#/${GAME_ID}`;
export const roomHash = (code: string) => `#/${GAME_ID}/room/${code}`;
export const soloHash = (n: number, levelsQuery: string) => `#/${GAME_ID}/solo?n=${n}&${levelsQuery}`;
