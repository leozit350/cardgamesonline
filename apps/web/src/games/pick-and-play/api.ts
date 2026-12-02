import type { BotLevel, PlayerCount, RoomInfo } from "@pnp/engine";
import { api } from "../../shared/net";
import { getPlayerId } from "../../shared/playerId";

export const quickPlay = () => api<{ code: string }>("/api/quickplay", { playerId: getPlayerId() });
export const quickStartNew = (numPlayers: PlayerCount, botLevel: BotLevel = "normal") =>
  api<{ code: string }>("/api/quickplay", { playerId: getPlayerId(), fresh: true, numPlayers, botLevel });
export const getLobbyStats = () => api<{ joinable: number; playersOnline: number }>("/api/lobby");
export const createRoom = (isPublic: boolean, numPlayers: PlayerCount) =>
  api<{ code: string }>("/api/rooms", { playerId: getPlayerId(), isPublic, numPlayers });
export const getRoom = (code: string) => api<RoomInfo>(`/api/rooms/${encodeURIComponent(code)}`);
