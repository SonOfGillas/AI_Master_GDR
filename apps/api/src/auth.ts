import type { Env } from "./env";
import { unauthorized } from "./http";

const enc = new TextEncoder();

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", typeof input === "string" ? enc.encode(input) : input);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison: both sides are hashed first so lengths always match. */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Random URL-safe token with `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Short random id for rows (campaigns, matches, invites). */
export const newId = () => randomToken(9); // 12 url-safe chars, 72 bits

// The browser generates a 128-bit key (plan 7.6): accept 22-128 url-safe or hex chars.
const PLAYER_KEY = /^[A-Za-z0-9_-]{22,128}$/;

export type Caller =
  | { kind: "admin" }
  // keyHash: the player (an alias resolved, login by name); rawHash: this browser's own key.
  | { kind: "player"; keyHash: string; rawHash: string }
  | { kind: "anonymous" };

/**
 * Identifies the caller. A wrong admin key is a 401, never a silent downgrade to player.
 */
export async function identify(request: Request, env: Env): Promise<Caller> {
  const adminKey = request.headers.get("x-admin-key");
  if (adminKey !== null) {
    if (await sameSecret(adminKey, env.ADMIN_KEY)) return { kind: "admin" };
    throw unauthorized("Chiave admin non valida");
  }
  const playerKey = request.headers.get("x-player-key");
  if (playerKey !== null) {
    if (!PLAYER_KEY.test(playerKey)) throw unauthorized("Chiave giocatore non valida");
    const h = await sha256Hex(playerKey);
    return { kind: "player", keyHash: h, rawHash: h };
  }
  return { kind: "anonymous" };
}
