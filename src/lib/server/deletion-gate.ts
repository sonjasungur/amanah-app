import {
  ANCHOR_SQL,
  anchorMacOf,
  anchorOf,
  anchorTime,
  checkAnchor,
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
import type { ServerRepository } from "./repository/types";

async function readAnchor(): Promise<LedgerAnchor | null> {
  const { prisma } = await import("./prisma");
  return prisma.deletionLedgerAnchor.findUnique({ where: { id: 1 }, select: { epoch: true, seq: true, mac: true } });
}

export interface LedgerRunResult {
  accounts: number;
  folders: number;
  versions: number;
  consents: number;
  credentials?: number;
  sessions?: number;
}

/** Longest standstill without heartbeat before a start needs the external confirmation (default 6 h). */
function maxGapMs(env: NodeJS.ProcessEnv = process.env): number {
  const hours = Number(env.AMANAH_DELETION_LEDGER_MAX_GAP_HOURS ?? "6");
  return (Number.isFinite(hours) && hours > 0 ? hours : 6) * 3600 * 1000;
}

/**
 * Checks the ledger and applies it. Repeating this is harmless, so a normal start, the start after a
 * restore and the periodic reconciliation are the same path. Anything unclear throws: no service is
 * better than deleted data coming back (fail closed). At start ("start") the freshness after a long
 * standstill is checked too; the ledger is never created here (`deletion-ledger.mjs init`).
 */
export async function enforceDeletionLedger(mode: "start" | "periodic" = "start"): Promise<LedgerRunResult> {
  const none = { accounts: 0, folders: 0, versions: 0, consents: 0 };
  if (!isDeletionLedgerEnabled()) return none;
  const config = readLedgerConfig();
  if (isRestorePending(config)) throw new LedgerError("restore_pending");
  const now = new Date();
  if (!isPostgresStorage()) {
    const entries = verifyLedger(config);
    if (entries.length === 0) throw new LedgerError("ledger_missing");
    if (mode === "start") checkFreshness(config, entries, maxGapMs(), now);
    touchMarks(config, entries, now);
    return none;
  }
  const { prisma } = await import("./prisma");
  const stored = await readAnchor();
  checkAnchor(config, stored);
  const entries = verifyLedger(config, stored);
  // Deleted together with the head: never silently start a new ledger (Fable NP-H2).
  if (entries.length === 0) throw new LedgerError("ledger_missing");
  // A database without anchor next to an existing ledger: a backup from before the ledger, or a new database.
  if (!stored) throw new LedgerError("anchor_missing");
  // A database older than what the ledger still covers (manual restore of a too old backup).
  if ((anchorTime(stored)?.getTime() ?? 0) < ledgerCoversFrom(entries).getTime()) throw new LedgerError("backup_not_covered");
  if (mode === "start") checkFreshness(config, entries, maxGapMs(), now);
  const result = await prisma.$transaction(async (tx) => {
    const db = {
      rows: (sql: string) => tx.$queryRawUnsafe<{ id: string }[]>(sql),
      exec: (sql: string, params: unknown[]) => tx.$executeRawUnsafe(sql, ...params),
    };
    const applied = await replayDeletions(db, config, entries, stored);
    const anchor = anchorOf(entries);
    await tx.$executeRawUnsafe(ANCHOR_SQL, anchor.epoch, anchor.seq, anchorMacOf(config, anchor, now));
    return applied;
  });
  touchMarks(config, entries, now);
  const changed = result.accounts + result.folders + result.versions + result.consents + (result.credentials ?? 0) + (result.sessions ?? 0);
  if (changed > 0) console.info(`[deletion-ledger] applied: ${JSON.stringify(result)}`);
  return result;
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
    const changed = result.accounts + result.folders + result.versions + result.consents + (result.credentials ?? 0) + (result.sessions ?? 0);
    if (changed > 0) console.error(`[deletion-ledger] ALARM deleted data reappeared and was deleted again: ${JSON.stringify(result)}`);
  } catch (error) {
    closeLedgerGate();
    const code = error instanceof LedgerError ? error.code : error instanceof Error ? error.name : "unknown";
    console.error(`[deletion-ledger] ALARM reconciliation failed (${code}): stopping`);
    exit(1);
  }
}

export const LEDGER_RECONCILE_INTERVAL_MS = 15 * 60 * 1000;
let reconcileStarted = false;

/** Every 15 minutes while the ledger is on. */
export function startLedgerReconciliation(): void {
  if (reconcileStarted || !isDeletionLedgerEnabled()) return;
  reconcileStarted = true;
  setInterval(() => void reconcileDeletionLedger(), LEDGER_RECONCILE_INTERVAL_MS).unref();
}

async function moveAnchor(repo: ServerRepository, seq: number, epoch: number, config: LedgerConfig): Promise<void> {
  try {
    await repo.setDeletionLedgerAnchor?.({ epoch, seq, mac: anchorMacOf(config, { epoch, seq }, new Date()) });
  } catch {
    // Only an additional check; the head file still holds the position.
    console.error("[deletion-ledger] anchor not updated");
  }
}

/**
 * Every deletion is recorded first and goes ahead only then. If recording fails, nothing is
 * deleted and the caller gets an error to retry; if deleting fails, the record is cancelled.
 */
export function withDeletionLedger(repo: ServerRepository, config: LedgerConfig): ServerRepository {
  const guarded = async <T>(events: DeletionEvent[], action: () => Promise<T>, succeeded: (value: T) => boolean = () => true): Promise<T> => {
    const entries = events.map((event) => recordDeletion(config, event));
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
    if (last) await moveAnchor(repo, last.seq, last.epoch, config);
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
