import {
  ANCHOR_SQL,
  CURRENT_GENERATION_SQL,
  GENERATION_SQL,
  anchorMacOf,
  anchorOf,
  anchorTime,
  checkAnchor,
  checkClock,
  checkFreshness,
  ledgerCoversFrom,
  touchMarks,
  verifyLedger,
  cancelDeletion,
  isDeletionLedgerEnabled,
  isRestorePending,
  LedgerError,
  purgeDamagedCopies,
  purgeLedger,
  readLedgerConfig,
  recordDeletion,
  replayDeletions,
  type DeletionEvent,
  type LedgerAnchor,
  type LedgerConfig,
} from "./deletion-ledger";
import { isPostgresStorage } from "./config";
import {
  ADVANCE_GENERATION_SQL,
  compareWithReference,
  pushReference,
  referenceFromEnv,
  referenceInstance,
  signReference,
  type ReferenceAdapter,
} from "./ledger-reference";
import type { ServerRepository } from "./repository/types";

type Tx = {
  $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number>;
};

async function readAnchorAndGeneration(db: Tx): Promise<{ anchor: LedgerAnchor | null; generation: number }> {
  const rows = await db.$queryRawUnsafe<LedgerAnchor[]>("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
  const gen = await db.$queryRawUnsafe<{ g: bigint | number }[]>(CURRENT_GENERATION_SQL);
  return { anchor: rows[0] ?? null, generation: Number(gen[0]?.g ?? 0) };
}

/** Writes the anchor forward only, bound to the next database generation (Fable NP2-H1, NP2-H3). Returns it. */
export async function writeAnchor(db: Tx, config: LedgerConfig, anchor: { epoch: number; seq: number }, now: Date = new Date()): Promise<number> {
  const gen = Number((await db.$queryRawUnsafe<{ g: bigint | number }[]>(GENERATION_SQL))[0].g);
  await db.$executeRawUnsafe(ANCHOR_SQL, anchor.epoch, anchor.seq, anchorMacOf(config, anchor, now, config.activeKid, gen));
  return gen;
}

/**
 * External reference (owner order 01.12.2026). Required in production whenever the ledger is on: without it a joint
 * rollback of database, ledger and local control files cannot be detected.
 */
export function referenceAdapter(env: NodeJS.ProcessEnv = process.env): ReferenceAdapter | null {
  const adapter = referenceFromEnv(env);
  if (!adapter && env.NODE_ENV === "production") throw new LedgerError("reference_missing");
  return adapter;
}

/** Pushes the current ledger end and database generation to the reference (forward only). */
export async function pushLedgerState(
  adapter: ReferenceAdapter | null,
  config: LedgerConfig,
  entries: { epoch: number; seq: number; mac: string }[],
  generation: number,
): Promise<void> {
  if (!adapter) return;
  const last = entries.at(-1);
  if (!last) return;
  const state = signReference(config.keys, config.activeKid, {
    instance: referenceInstance(),
    epoch: last.epoch,
    seq: last.seq,
    lastMac: last.mac,
    generation,
  });
  await pushReference(adapter, config.keys, state);
  setVerifiedGeneration(generation);
}

/** The highest database generation this process has written or verified (per-request guard, watchdog). */
export function setVerifiedGeneration(generation: number, afterReconciliation = false): void {
  const g = globalThis as unknown as { __amanahVerifiedGeneration?: number };
  // After a successful full reconciliation the database's own generation is the new baseline.
  g.__amanahVerifiedGeneration = afterReconciliation ? generation : Math.max(g.__amanahVerifiedGeneration ?? 0, generation);
}

export function verifiedGeneration(): number {
  return (globalThis as unknown as { __amanahVerifiedGeneration?: number }).__amanahVerifiedGeneration ?? 0;
}

export interface LedgerRunResult {
  accounts: number;
  folders: number;
  versions: number;
  consents: number;
  credentials?: number;
  sessions?: number;
  late?: number;
  restored?: boolean;
}

/**
 * Longest standstill without heartbeat before a start needs the external confirmation. Default 45 minutes
 * (three reconciliation intervals; Fable NP2-H2), never more than 6 hours whatever the variable says.
 */
export function maxGapMs(env: NodeJS.ProcessEnv = process.env): number {
  const minutes = Number(env.AMANAH_DELETION_LEDGER_MAX_GAP_MINUTES ?? "45");
  const m = Number.isFinite(minutes) && minutes > 0 ? minutes : 45;
  return Math.min(m, 360) * 60 * 1000;
}

/**
 * Checks the ledger and applies it. Repeating this is harmless, so a normal start, the start after a
 * restore and the periodic reconciliation are the same path. Anything unclear throws: no service is
 * better than deleted data coming back (fail closed). At start ("start") the freshness after a
 * standstill is checked too; the ledger is never created here (`deletion-ledger.mjs init`).
 */
export async function enforceDeletionLedger(mode: "start" | "periodic" = "start"): Promise<LedgerRunResult> {
  const none = { accounts: 0, folders: 0, versions: 0, consents: 0 };
  if (!isDeletionLedgerEnabled()) return none;
  const config = readLedgerConfig();
  if (isRestorePending(config)) throw new LedgerError("restore_pending");
  const now = new Date();
  const adapter = referenceAdapter();
  const reference = adapter ? await adapter.read() : null;
  const versus = (entries: Parameters<typeof compareWithReference>[2], generation: number | null) => {
    if (!reference) return undefined;
    const verdict = compareWithReference(config.keys, referenceInstance(), entries, generation, reference, now.getTime());
    if (!verdict.ok) throw new LedgerError(verdict.code);
    return verdict;
  };
  if (!isPostgresStorage()) {
    const entries = verifyLedger(config);
    if (entries.length === 0) throw new LedgerError("ledger_missing");
    versus(entries, null);
    checkClock(config, null, now);
    // Time-based freshness only without an external reference (development); with it, counters decide.
    if (mode === "start" && !adapter) checkFreshness(config, entries, maxGapMs(), now);
    touchMarks(config, entries, now);
    await pushLedgerState(adapter, config, entries, 0);
    return none;
  }
  const { prisma } = await import("./prisma");
  const { result, entries, generation } = await prisma.$transaction(async (tx) => {
    const { anchor: stored, generation: dbGeneration } = await readAnchorAndGeneration(tx as unknown as Tx);
    checkAnchor(config, stored, dbGeneration);
    const entries = verifyLedger(config, stored);
    // Deleted together with the head: never silently start a new ledger (Fable NP-H2).
    if (entries.length === 0) throw new LedgerError("ledger_missing");
    // A database without anchor next to an existing ledger: a backup from before the ledger, or a new database.
    if (!stored) throw new LedgerError("anchor_missing");
    // A database older than what the ledger still covers (manual restore of a too old backup).
    if ((anchorTime(stored)?.getTime() ?? 0) < ledgerCoversFrom(entries).getTime()) throw new LedgerError("backup_not_covered");
    // External reference: counters and hash chain decide about rollback and restore, not the clock.
    const verdict = versus(entries, dbGeneration);
    const restoredByReference = verdict?.databaseRestored;
    checkClock(config, stored, now);
    if (mode === "start" && !adapter) checkFreshness(config, entries, maxGapMs(), now);
    const db = {
      rows: (sql: string) => tx.$queryRawUnsafe<{ id: string }[]>(sql),
      exec: (sql: string, params: unknown[]) => tx.$executeRawUnsafe(sql, ...params),
    };
    const applied = await replayDeletions(db, config, entries, stored, restoredByReference);
    if (verdict?.databaseRestored) await tx.$queryRawUnsafe(ADVANCE_GENERATION_SQL, verdict.referenceGeneration);
    const generation = await writeAnchor(tx as unknown as Tx, config, anchorOf(entries), now);
    touchMarks(config, entries, now);
    return { result: applied, entries, generation };
  });
  // Only after the database is reconciled: the reference moves on (fails closed if unreachable).
  await pushLedgerState(adapter, config, entries, generation);
  setVerifiedGeneration(generation, true);
  const changed = result.accounts + result.folders + result.versions + result.consents + (result.credentials ?? 0) + (result.sessions ?? 0);
  if (changed > 0) console.info(`[deletion-ledger] applied: ${JSON.stringify(result)}`);
  return result;
}

/**
 * Switching the ledger off does not switch the protection off (Fable NP2-H1): a database that carries an anchor was
 * run with the ledger and must not start without it.
 */
export async function refuseIfLedgerSwitchedOff(): Promise<void> {
  if (isDeletionLedgerEnabled() || !isPostgresStorage()) return;
  const { prisma } = await import("./prisma");
  let rows: { n: number }[];
  try {
    rows = await prisma.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM deletion_ledger_anchor");
  } catch {
    return; // table not there yet (older database before the migration): nothing was ever recorded
  }
  if ((rows[0]?.n ?? 0) > 0) throw new LedgerError("ledger_disabled");
}

/**
 * Periodic reconciliation while the application runs (owner order 01.12.2026): a database restored by hand
 * (psql) brings deleted accounts back only until the next run. Anything found is deleted again and raised as
 * ALARM (prod-check.sh reads it). A ledger that fails its checks closes the gate and ends the process, so the
 * restart refuses to start: never silent operation.
 */
export async function reconcileDeletionLedger(exit: (code: number) => never = process.exit): Promise<void> {
  const { closeLedgerGate } = await import("./ledger-readiness");
  try {
    const result = await enforceDeletionLedger("periodic");
    // Deletions recorded in the last minutes may still be in progress: only older ones count as reappeared (NP2-N3).
    const reappeared = (result.late ?? 0) + (result.credentials ?? 0) + (result.sessions ?? 0) + (result.restored ? 1 : 0);
    if (reappeared > 0) console.error(`[deletion-ledger] ALARM deleted data reappeared and was deleted again: ${JSON.stringify(result)}`);
  } catch (error) {
    closeLedgerGate();
    console.error(`[deletion-ledger] ALARM reconciliation failed (${failureCodeOf(error)}): stopping`);
    exit(1);
  }
}

/** A code only: messages of database errors can contain host or database names (Fable NP2-N2). */
export function failureCodeOf(error: unknown): string {
  if (error instanceof LedgerError) return error.code;
  const code = (error as { code?: unknown })?.code;
  if (typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code)) return code;
  return error instanceof Error ? error.name : "unknown";
}

/**
 * Restore lock (owner order 01.12.2026, Fable NP2-M2): compares the database generation with the highest generation
 * this process has written or verified. A lower value means the database was set back under the running
 * application: the gate closes at once (503 for every request, background jobs pause) and only a successful full
 * reconciliation against the external reference opens it again. Used per request (with a 2-second cache) by the
 * proxy and every minute by the watchdog.
 */
const CHECK_TTL_MS = 2000;

export async function ensureDatabaseCurrent(exit: (code: number) => never = process.exit, ttlMs = CHECK_TTL_MS): Promise<boolean> {
  const { closeLedgerGate, isLedgerGateOpen, openLedgerGate } = await import("./ledger-readiness");
  if (!isDeletionLedgerEnabled()) return true;
  if (!isLedgerGateOpen()) return false;
  if (!isPostgresStorage()) return true;
  const g = globalThis as unknown as { __amanahGenerationCheckedAt?: number };
  if (Date.now() - (g.__amanahGenerationCheckedAt ?? 0) < ttlMs) return true;
  const { prisma } = await import("./prisma");
  let current: number;
  try {
    current = Number((await prisma.$queryRawUnsafe<{ g: bigint | number }[]>(CURRENT_GENERATION_SQL))[0]?.g ?? 0);
  } catch {
    // Database not answering (outage, or connections cut by a restore): nothing is served until it answers and the
    // generation has been checked (fail closed). No restore is assumed — no password reset (NP2-M1).
    return false;
  }
  if (current >= verifiedGeneration()) {
    g.__amanahGenerationCheckedAt = Date.now();
    return true;
  }
  closeLedgerGate();
  console.error("[deletion-ledger] ALARM database set back under the running application: gate closed, reconciling");
  await reconcileDeletionLedger(exit);
  g.__amanahGenerationCheckedAt = Date.now();
  openLedgerGate();
  return false;
}

export async function watchDatabaseState(exit: (code: number) => never = process.exit): Promise<"ok" | "reconciled"> {
  return (await ensureDatabaseCurrent(exit, 0)) ? "ok" : "reconciled";
}

export function resetWatchForTests(): void {
  const g = globalThis as unknown as { __amanahGenerationCheckedAt?: number; __amanahVerifiedGeneration?: number };
  g.__amanahGenerationCheckedAt = 0;
}

export const LEDGER_RECONCILE_INTERVAL_MS = 15 * 60 * 1000;
let reconcileStarted = false;

export const LEDGER_WATCH_INTERVAL_MS = 60 * 1000;

/** Every 15 minutes the full reconciliation, every minute the watchdog, while the ledger is on. */
export function startLedgerReconciliation(): void {
  if (reconcileStarted || !isDeletionLedgerEnabled()) return;
  reconcileStarted = true;
  setInterval(() => void reconcileDeletionLedger(), LEDGER_RECONCILE_INTERVAL_MS).unref();
  void watchDatabaseState();
  setInterval(() => void watchDatabaseState(), LEDGER_WATCH_INTERVAL_MS).unref();
}

/**
 * Recording failed (missing, damaged or stale ledger at runtime, Fable NP2-H1): the gate closes, ALARM, and the
 * process ends so that the restart refuses to start. Under the test runner the process stays (the error is thrown).
 */
function failClosed(error: unknown): void {
  void import("./ledger-readiness").then(({ closeLedgerGate }) => closeLedgerGate());
  console.error(`[deletion-ledger] ALARM recording failed (${failureCodeOf(error)}): stopping`);
  if (!process.env.VITEST) setImmediate(() => process.exit(1));
}

async function moveAnchor(repo: ServerRepository, config: LedgerConfig, adapter: ReferenceAdapter | null): Promise<void> {
  try {
    const entries = verifyLedger(config);
    const last = entries.at(-1)!;
    let generation = 0;
    await repo.setDeletionLedgerAnchor?.({ epoch: last.epoch, seq: last.seq }, (g) => {
      generation = g;
      return anchorMacOf(config, { epoch: last.epoch, seq: last.seq }, new Date(), config.activeKid, g);
    });
    await pushLedgerState(adapter, config, entries, generation || verifiedGeneration());
  } catch (error) {
    // The deletion itself went through; the next reconciliation (≤ 15 min) moves anchor and reference.
    console.error(`[deletion-ledger] ALARM anchor or reference not updated (${failureCodeOf(error)})`);
  }
}

/**
 * Every deletion is recorded first and goes ahead only then. If recording fails, nothing is
 * deleted and the caller gets an error to retry; if deleting fails, the record is cancelled.
 */
export function withDeletionLedger(repo: ServerRepository, config: LedgerConfig): ServerRepository {
  const guarded = async <T>(events: DeletionEvent[], action: () => Promise<T>, succeeded: (value: T) => boolean = () => true): Promise<T> => {
    let entries: ReturnType<typeof recordDeletion>[];
    try {
      entries = events.map((event) => recordDeletion(config, event));
    } catch (error) {
      if (error instanceof LedgerError) failClosed(error);
      throw error;
    }
    // Recorded externally before anything is deleted: an unreachable reference refuses the deletion (fail closed).
    const adapter = referenceAdapter();
    try {
      await pushLedgerState(adapter, config, verifyLedger(config), verifiedGeneration());
    } catch (error) {
      entries.forEach((entry) => cancelDeletion(config, entry.seq));
      console.error(`[deletion-ledger] ALARM reference not written (${failureCodeOf(error)}): deletion refused`);
      throw error;
    }
    const cancelAll = () => entries.forEach((entry) => cancelDeletion(config, entry.seq));
    let value: T;
    try {
      value = await action();
    } catch (error) {
      cancelAll();
      throw error;
    }
    if (!succeeded(value)) cancelAll();
    const last = entries.at(-1);
    if (last) await moveAnchor(repo, config, adapter);
    return value;
  };

  const wrapped: ServerRepository = Object.create(repo);
  wrapped.deleteUser = (userId) => guarded([{ kind: "account_deleted", userId }], () => repo.deleteUser(userId));
  // T-1: an automatically removed unconfirmed registration is recorded like an account deletion,
  // so that a restore cannot bring it back. Cancelled when the account was confirmed meanwhile.
  wrapped.deleteUnverifiedUser = (userId, createdAtOrBefore) =>
    guarded([{ kind: "account_deleted", userId }], () => repo.deleteUnverifiedUser(userId, createdAtOrBefore), (deleted) => deleted);
  // A new password must not be undone by a restore: the old hash from a backup is made unusable (NP-M3).
  wrapped.updatePassword = (userId, newPassword) => guarded([{ kind: "credentials_changed", userId }], () => repo.updatePassword(userId, newPassword));
  wrapped.deleteAmanahData = (userId) => guarded([{ kind: "folder_deleted", userId }], () => repo.deleteAmanahData(userId));
  wrapped.deleteDataVersions = (userId) => guarded([{ kind: "history_deleted", userId }], () => repo.deleteDataVersions(userId));
  wrapped.revokeConsent = (userId, purpose) => guarded([{ kind: "consent_withdrawn", userId, purpose }], () => repo.revokeConsent(userId, purpose));
  wrapped.deleteDataVersionsUpTo = async (userId, versionId) => {
    const target = await repo.getDataVersion(userId, versionId);
    // Foreign or expired: nothing to record. The repository answers as before.
    if (!target) return repo.deleteDataVersionsUpTo(userId, versionId);
    return guarded(
      [{ kind: "history_deleted", userId, upTo: new Date(target.createdAt) }],
      () => repo.deleteDataVersionsUpTo(userId, versionId),
      (deleted) => deleted,
    );
  };
  return wrapped;
}

export function purgeDeletionLedgerIfEnabled(): number {
  if (!isDeletionLedgerEnabled()) return 0;
  const config = readLedgerConfig();
  return purgeLedger(config) + purgeDamagedCopies(config);
}
