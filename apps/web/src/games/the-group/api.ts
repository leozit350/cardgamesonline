import type { BotLevelName, Mode, PlayerCount, RoomInfo } from "@cgo/the-group-engine";
import { api } from "../../shared/net";
import { getPlayerId } from "../../shared/playerId";

const P = "/api/the-group";
export const quickPlay = (numPlayers: PlayerCount) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), numPlayers });
export const quickStartNew = (numPlayers: PlayerCount) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), fresh: true, numPlayers });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>(`${P}/lobby`);
export const createRoom = (o: { isPublic: boolean; numPlayers: PlayerCount; botLevel: BotLevelName; mode: Mode; mission: number; targetDifficulty: number }) =>
  api<{ code: string }>(`${P}/rooms`, { playerId: getPlayerId(), ...o });
export const getRoom = (code: string) => api<RoomInfo>(`${P}/rooms/${encodeURIComponent(code)}`);
