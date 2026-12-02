import "server-only";
import { getAuthenticatedUserId } from "@/lib/server/auth-utils";
import { checkRateLimit } from "@/lib/ai/rate-limit";

/**
 * Shared gate for the server interfaces of locked inheritance content (/api/testament/modellrechnung, /api/testament/ampel).
 * Order (coordinator 02.12.2026): the release lock (403) is checked by the caller first, then login (401), then the
 * rate limit (429); only then the caller reads the body, with a size limit (413, leseJsonMitGrenze).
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
  | { status: 413; body: { fehler: string } }
  | { status: 429; body: { fehler: string }; retryAfterMs?: number };

/** Fable RC-L3: the bodies of these interfaces are small (six fields or the farāʾiḍ input); 16 KB is plenty. */
export const MAX_BODY_BYTES = 16 * 1024;

const ZU_GROSS = { status: 413, body: { fehler: "Anfrage zu groß." } } as const;

/**
 * Reads the JSON body with a size limit, before anything is parsed: a Content-Length above the limit is refused
 * without reading; without a (valid) Content-Length the stream is read only up to the limit and then cancelled.
 * Returns the parsed value (null for invalid JSON) or the 413 answer.
 */
export async function leseJsonMitGrenze(request: Request, max: number = MAX_BODY_BYTES): Promise<{ wert: unknown } | typeof ZU_GROSS> {
  const angabe = request.headers.get("content-length");
  if (angabe !== null && /^\d+$/.test(angabe.trim()) && Number(angabe) > max) return ZU_GROSS;
  if (!request.body) return { wert: null };
  const reader = request.body.getReader();
  const teile: Uint8Array[] = [];
  let laenge = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    laenge += value.byteLength;
    if (laenge > max) {
      await reader.cancel().catch(() => undefined);
      return ZU_GROSS;
    }
    teile.push(value);
  }
  const bytes = new Uint8Array(laenge);
  let pos = 0;
  for (const t of teile) {
    bytes.set(t, pos);
    pos += t.byteLength;
  }
  try {
    return { wert: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { wert: null };
  }
}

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
