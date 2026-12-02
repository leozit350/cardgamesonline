import { lsGet, lsSet } from "./storage";

// Storage keys keep their original names so existing players keep their identity.
function uuid(): string {
  try { return crypto.randomUUID(); } catch {
    return "p-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

let cachedId: string | null = null;
/** Stable random id for this browser; the server uses it to reserve seats. Shared by all games. */
export function getPlayerId(): string {
  if (cachedId) return cachedId;
  let id = lsGet("pnp.playerId");
  if (!id) { id = uuid(); lsSet("pnp.playerId", id); }
  cachedId = id;
  return id;
}

export function getName(): string {
  let n = lsGet("pnp.name");
  if (!n) {
    n = "Guest " + Math.floor(100 + Math.random() * 900);
    lsSet("pnp.name", n);
  }
  return n;
}
export function setName(n: string): void { lsSet("pnp.name", n.trim().slice(0, 20)); }
