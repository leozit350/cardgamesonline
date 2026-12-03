import type { BotLevel, RoomInfo } from "@cgo/wolf-in-the-forest-engine";
import { api } from "../../shared/net";
import { getPlayerId } from "../../shared/playerId";

const P = "/api/wolf-in-the-forest";
export const quickPlay = (botLevel?: BotLevel) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), botLevel });
export const quickStartNew = (botLevel?: BotLevel) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), fresh: true, botLevel });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>(`${P}/lobby`);
export const createRoom = (isPublic: boolean, botLevel: BotLevel = "normal") =>
  api<{ code: string }>(`${P}/rooms`, { playerId: getPlayerId(), isPublic, numPlayers: 2, botLevel });
export const getRoom = (code: string) => api<RoomInfo>(`${P}/rooms/${encodeURIComponent(code)}`);
