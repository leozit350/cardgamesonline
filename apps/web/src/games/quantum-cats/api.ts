import type { BotLevel, PlayerCount, RoomInfo } from "@cgo/quantum-cats-engine";
import { api } from "../../shared/net";
import { getPlayerId } from "../../shared/playerId";

const P = "/api/quantum-cats";
export const quickPlay = () => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId() });
export const quickStartNew = (numPlayers: PlayerCount) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), fresh: true, numPlayers });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>(`${P}/lobby`);
export const createRoom = (isPublic: boolean, numPlayers: PlayerCount, botLevel: BotLevel = "normal") =>
  api<{ code: string }>(`${P}/rooms`, { playerId: getPlayerId(), isPublic, numPlayers, botLevel });
export const getRoom = (code: string) => api<RoomInfo>(`${P}/rooms/${encodeURIComponent(code)}`);
