import "server-only";
import { getAuthenticatedUserId } from "@/lib/server/auth-utils";
import { checkRateLimit } from "@/lib/ai/rate-limit";

/**
 * Shared gate for the server interfaces of locked inheritance content (/api/testament/modellrechnung, /api/testament/ampel).
 * Order (coordinator 02.12.2026): the release lock (403) is checked by the caller first, then login (401), then the
 * rate limit (429); only then the caller reads the body.
 */
export interface AnfrageBausteine {
  /** Session check as in the other dashboard APIs (cookie session, same origin). */
  nutzer: (request: Request) => Promise<string | null>;
  /** The existing in-memory limiter (src/lib/ai/rate-limit.ts). */
  rateLimit: (key: string) => { allowed: boolean; retryAfterMs?: number };
}

/** 20 requests per user, interface and minute. */
export const ANFRAGE_LIMIT = { max: 20, windowMs: 60_000 } as const;

export const STANDARD_BAUSTEINE: AnfrageBausteine = {
  nutzer: getAuthenticatedUserId,
  rateLimit: (key) => checkRateLimit(key, ANFRAGE_LIMIT.max, ANFRAGE_LIMIT.windowMs),
};

export type AnfrageAbgelehnt =
  | { status: 401; body: { fehler: string } }
  | { status: 429; body: { fehler: string }; retryAfterMs?: number };

/** Login and rate limit; returns the user id or the refusal. */
export async function anmeldungUndLimit(request: Request, schnittstelle: string, bausteine: AnfrageBausteine): Promise<{ userId: string } | AnfrageAbgelehnt> {
  const userId = await bausteine.nutzer(request);
  if (!userId) return { status: 401, body: { fehler: "Nicht angemeldet." } };
  const rate = bausteine.rateLimit(`${schnittstelle}:${userId}`);
  if (!rate.allowed) return { status: 429, body: { fehler: "Zu viele Anfragen. Bitte kurz warten." }, retryAfterMs: rate.retryAfterMs };
  return { userId };
}

/** JSON answer with no-store and, for 429, Retry-After. */
export function antwortHeader(antwort: { status: number; retryAfterMs?: number }): Record<string, string> {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (antwort.status === 429 && antwort.retryAfterMs) headers["Retry-After"] = String(Math.ceil(antwort.retryAfterMs / 1000));
  return headers;
}
