import type { BotLevel, Mode, PlayerCount, RoomInfo } from "@cgo/ninety-nine-up-engine";
import { api } from "../../shared/net";
import { getPlayerId } from "../../shared/playerId";

const P = "/api/ninety-nine-up";
export const quickPlay = () => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId() });
export const quickStartNew = (numPlayers: PlayerCount) => api<{ code: string }>(`${P}/quickplay`, { playerId: getPlayerId(), fresh: true, numPlayers });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>(`${P}/lobby`);
export const createRoom = (isPublic: boolean, numPlayers: PlayerCount, botLevel: BotLevel, mode: Mode) =>
  api<{ code: string }>(`${P}/rooms`, { playerId: getPlayerId(), isPublic, numPlayers, botLevel, mode });
export const getRoom = (code: string) => api<RoomInfo>(`${P}/rooms/${encodeURIComponent(code)}`);
