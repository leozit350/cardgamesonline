import type { Env } from "./env";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/;

export function generateCode(): string {
  const b = new Uint8Array(5);
  crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += CODE_ALPHABET[x % CODE_ALPHABET.length];
  return s;
}

/** Strip control chars, collapse whitespace, trim, cap length. */
export function sanitizeText(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function validPlayerId(s: unknown): s is string {
  return typeof s === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(s);
}

export function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Returns the value for Access-Control-Allow-Origin, or null if not allowed. */
export function originAllowed(env: Env, origin: string | null): string | null {
  const list = allowedOrigins(env);
  if (list.includes("*")) return "*";
  if (origin && list.includes(origin)) return origin;
  return null;
}
