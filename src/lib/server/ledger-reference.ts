import { createHmac, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Independent external reference for the deletion ledger (owner order 01.12.2026): a signed, forward-only state kept
 * OUTSIDE the production server. Without it, a snapshot that sets database, ledger and all local control files back
 * together is undetectable. Compared by counters and the hash chain, never by time:
 *   epoch/seq   position of the newest ledger entry       (rolled-back ledger  → behind the reference)
 *   lastMac     MAC of that entry (head of the hash chain) (forged ledger       → chain mismatch)
 *   generation  value of the database sequence deletion_ledger_generation at the last anchor write
 *                                                          (restored database   → database generation behind)
 * The reference service only stores and refuses to go backwards (409); it holds no key and cannot forge a state.
 * The app signs each state with a key derived from the ledger key.
 *
 * Adapters (interchangeable): "http" (any small service, e.g. scripts/testing/ledger-reference-server.mjs on a host
 * outside production), "file" (development and tests only; refused in production). Unreachable or invalid → the
 * caller fails closed. No project imports: scripts/deletion-ledger.mjs loads this file directly.
 */
export interface ReferenceState {
  instance: string;
  epoch: number;
  seq: number;
  lastMac: string;
  generation: number;
  kid: string;
  mac: string;
}

export interface StoredReference extends ReferenceState {
  /** Server-side counter, +1 on every accepted write. */
  counter: number;
}

export interface ReferenceReadResult {
  state: StoredReference | null;
  /** Clock of the reference service (ms), for the clock check against an external source. */
  serverTime: number;
}

export interface ReferenceAdapter {
  readonly kind: "http" | "file";
  read(): Promise<ReferenceReadResult>;
  /** Forward-only: a write that is not ahead of the stored state is refused by the service (ok: false, conflict). */
  write(state: ReferenceState): Promise<{ ok: true } | { ok: false; conflict: boolean }>;
}

export class ReferenceError extends Error {
  readonly code: "reference_unreachable" | "reference_invalid" | "reference_missing" | "reference_conflict" | "reference_not_configured";
  constructor(code: ReferenceError["code"]) {
    super(code);
    this.name = "ReferenceError";
    this.code = code;
  }
}

function derived(key: Buffer): Buffer {
  return createHmac("sha256", key).update("amanah-deletion-ledger|reference").digest();
}

function canonical(s: Omit<ReferenceState, "mac" | "kid">): string {
  return JSON.stringify(["reference", s.instance, s.epoch, s.seq, s.lastMac, s.generation]);
}

export function signReference(keys: Map<string, Buffer>, kid: string, s: Omit<ReferenceState, "mac" | "kid">): ReferenceState {
  const key = keys.get(kid);
  if (!key) throw new ReferenceError("reference_invalid");
  return { ...s, kid, mac: createHmac("sha256", derived(key)).update(canonical(s)).digest("base64url") };
}

export function verifyReference(keys: Map<string, Buffer>, s: ReferenceState): boolean {
  const key = keys.get(s.kid);
  if (!key || typeof s.mac !== "string") return false;
  const expected = Buffer.from(createHmac("sha256", derived(key)).update(canonical(s)).digest("base64url"));
  const given = Buffer.from(s.mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** true when a is ahead of b in (epoch, seq) or in generation — the forward-only rule of the service. */
export function isReferenceBehind(next: Pick<ReferenceState, "epoch" | "seq" | "generation">, stored: Pick<ReferenceState, "epoch" | "seq" | "generation">): boolean {
  if (next.epoch !== stored.epoch) return next.epoch < stored.epoch;
  return next.seq < stored.seq || next.generation < stored.generation;
}

// No TypeScript parameter properties: scripts/deletion-ledger.mjs loads this file with Node's type stripping.
class HttpAdapter implements ReferenceAdapter {
  readonly kind = "http" as const;
  private readonly url: string;
  private readonly token: string;
  private readonly instance: string;
  private readonly timeoutMs: number;
  constructor(url: string, token: string, instance: string, timeoutMs = 5000) {
    this.url = url;
    this.token = token;
    this.instance = instance;
    this.timeoutMs = timeoutMs;
  }

  private async call(method: "GET" | "PUT", body?: unknown): Promise<Response> {
    try {
      return await fetch(`${this.url.replace(/\/+$/, "")}/ref/${encodeURIComponent(this.instance)}`, {
        method,
        headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ReferenceError("reference_unreachable");
    }
  }

  async read(): Promise<ReferenceReadResult> {
    const res = await this.call("GET");
    const serverTime = Number(res.headers.get("x-server-time") ?? NaN);
    if (!Number.isFinite(serverTime)) throw new ReferenceError("reference_invalid");
    if (res.status === 404) return { state: null, serverTime };
    if (!res.ok) throw new ReferenceError(res.status === 401 || res.status === 403 ? "reference_invalid" : "reference_unreachable");
    return { state: (await res.json()) as StoredReference, serverTime };
  }

  async write(state: ReferenceState): Promise<{ ok: true } | { ok: false; conflict: boolean }> {
    const res = await this.call("PUT", state);
    if (res.ok) return { ok: true };
    if (res.status === 409) return { ok: false, conflict: true };
    throw new ReferenceError(res.status === 401 || res.status === 403 ? "reference_invalid" : "reference_unreachable");
  }
}

/** Development and tests only. Same forward-only rule as the service. */
class FileAdapter implements ReferenceAdapter {
  readonly kind = "file" as const;
  private readonly path: string;
  constructor(path: string) {
    this.path = path;
  }

  async read(): Promise<ReferenceReadResult> {
    if (!existsSync(this.path)) return { state: null, serverTime: Date.now() };
    try {
      return { state: JSON.parse(readFileSync(this.path, "utf8")) as StoredReference, serverTime: Date.now() };
    } catch {
      throw new ReferenceError("reference_invalid");
    }
  }

  async write(state: ReferenceState): Promise<{ ok: true } | { ok: false; conflict: boolean }> {
    const { state: stored } = await this.read();
    if (stored && isReferenceBehind(state, stored)) return { ok: false, conflict: true };
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.path}.tmp`;
    const fd = openSync(tmp, "w", 0o600);
    try {
      writeSync(fd, JSON.stringify({ ...state, counter: (stored?.counter ?? 0) + 1 }));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.path);
    return { ok: true };
  }
}

/**
 * AMANAH_DELETION_LEDGER_REFERENCE = "http" (with _URL, _TOKEN, _INSTANCE) | "file" (with _FILE, not in production) | ""
 * Returns null when nothing is configured; production refuses that (caller).
 */
export function referenceFromEnv(env: NodeJS.ProcessEnv = process.env): ReferenceAdapter | null {
  const kind = (env.AMANAH_DELETION_LEDGER_REFERENCE ?? "").trim();
  if (!kind) return null;
  if (kind === "http") {
    const url = env.AMANAH_DELETION_LEDGER_REFERENCE_URL?.trim();
    const token = env.AMANAH_DELETION_LEDGER_REFERENCE_TOKEN?.trim();
    const instance = env.AMANAH_DELETION_LEDGER_REFERENCE_INSTANCE?.trim() || "amanah-production";
    if (!url || !/^https?:\/\//.test(url) || !token || token.length < 24) throw new ReferenceError("reference_not_configured");
    if (env.NODE_ENV === "production" && url.startsWith("http://") && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url)) {
      // Plain http only towards a local tunnel endpoint; across networks the token must travel encrypted.
      throw new ReferenceError("reference_not_configured");
    }
    return new HttpAdapter(url, token, instance);
  }
  if (kind === "file") {
    const path = env.AMANAH_DELETION_LEDGER_REFERENCE_FILE?.trim();
    if (!path || env.AMANAH_DELETION_LEDGER_REFERENCE_FILE_ALLOWED !== "yes") throw new ReferenceError("reference_not_configured");
    return new FileAdapter(path);
  }
  throw new ReferenceError("reference_not_configured");
}

export function referenceInstance(env: NodeJS.ProcessEnv = process.env): string {
  return env.AMANAH_DELETION_LEDGER_REFERENCE_INSTANCE?.trim() || "amanah-production";
}

/** Writes forward; a conflict is fine only if the stored state is already at least as far (concurrent writer). */
export async function pushReference(adapter: ReferenceAdapter, keys: Map<string, Buffer>, state: ReferenceState): Promise<void> {
  const r = await adapter.write(state);
  if (r.ok) return;
  const { state: stored } = await adapter.read();
  if (stored && verifyReference(keys, stored) && !isReferenceBehind(stored, state)) return;
  throw new ReferenceError("reference_conflict");
}

/**
 * After a restored database was reconciled, its generation sequence is moved past the reference, so that the next
 * anchor write is ahead again (otherwise every later check would see a "restored" database).
 */
export const ADVANCE_GENERATION_SQL = "SELECT setval('deletion_ledger_generation', GREATEST($1::bigint, (SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM deletion_ledger_generation)))";

/** Max. difference between this clock and the reference's clock before the clock counts as manipulated. */
export const REFERENCE_CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

interface ChainEntry {
  epoch: number;
  seq: number;
  mac: string;
  prev: string;
}

export type ReferenceVerdict =
  | { ok: true; databaseRestored: boolean; referenceGeneration: number }
  | { ok: false; code: "reference_missing" | "reference_invalid" | "ledger_stale" | "ledger_tampered" | "clock_mismatch" };

/**
 * Compares ledger and database with the external reference (counters and hash chain, not time):
 * - reference ahead of the ledger → the ledger was set back (also together with head, watermark and database);
 * - the ledger entry at the reference position must carry the reference's MAC (or link to it after a purge);
 * - database generation behind the reference → the database was restored (sessions end, passwords reapplied);
 * - the clock may differ from the reference's clock by at most REFERENCE_CLOCK_TOLERANCE_MS.
 */
export function compareWithReference(
  keys: Map<string, Buffer>,
  instance: string,
  entries: ChainEntry[],
  dbGeneration: number | null,
  read: ReferenceReadResult,
  now: number = Date.now(),
): ReferenceVerdict {
  const ref = read.state;
  if (!ref) return { ok: false, code: "reference_missing" };
  if (ref.instance !== instance || !verifyReference(keys, ref)) return { ok: false, code: "reference_invalid" };
  if (Math.abs(now - read.serverTime) > REFERENCE_CLOCK_TOLERANCE_MS) return { ok: false, code: "clock_mismatch" };
  const last = entries.at(-1);
  if (!last) return { ok: false, code: "ledger_stale" };
  if (ref.epoch > last.epoch || (ref.epoch === last.epoch && ref.seq > last.seq)) return { ok: false, code: "ledger_stale" };
  if (ref.epoch === last.epoch) {
    const at = entries.find((e) => e.epoch === ref.epoch && e.seq === ref.seq);
    if (at) {
      if (at.mac !== ref.lastMac) return { ok: false, code: "ledger_tampered" };
    } else if (!entries.some((e) => e.prev === ref.lastMac) && !(ref.seq < entries[0].seq)) {
      return { ok: false, code: "ledger_tampered" };
    }
  }
  return { ok: true, databaseRestored: dbGeneration !== null && dbGeneration < ref.generation, referenceGeneration: ref.generation };
}
