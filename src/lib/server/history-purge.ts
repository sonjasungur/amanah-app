import { purgeDeletionLedgerIfEnabled } from "./deletion-gate";
import { getServerRepository } from "./repository";
import { purgeExpiredLimits } from "./auth-rate-limit";
import { failureCode } from "./purge-failure";
import { isLedgerGateOpen } from "./ledger-readiness";
import { runUnverifiedAccountPurge, UNVERIFIED_PURGE_INTERVAL_MS } from "./unverified-account-purge";

const DAY_MS = 24 * 60 * 60 * 1000;
export const PURGE_RETRY_MS = 15 * 60 * 1000;
let started = false;
let retryPending = false;

export { failureCode };

/** Logs a count only, never content or account ids. A failed run tries again soon, not only tomorrow. */
export async function runHistoryPurge(repo = getServerRepository()): Promise<number> {
  if (!isLedgerGateOpen()) return 0; // restore lock: no job with personal data before the reconciliation
  try {
    const purged = await repo.purgeExpiredDataVersions();
    if (purged > 0) console.info(`[history] removed ${purged} expired versions`);
    return purged;
  } catch (error) {
    console.error(`[history] removing expired versions failed (${failureCode(error)}), next try in 15 minutes`);
    if (!retryPending) {
      retryPending = true;
      setTimeout(() => {
        retryPending = false;
        void runHistoryPurge(repo);
      }, PURGE_RETRY_MS).unref();
    }
    return 0;
  }
}

function runDeletionLedgerPurge(): void {
  try {
    const purged = purgeDeletionLedgerIfEnabled();
    if (purged > 0) console.info(`[deletion-ledger] removed ${purged} expired entries`);
  } catch (error) {
    console.error(`[deletion-ledger] removing expired entries failed (${failureCode(error)})`);
  }
}

/**
 * Runs at server start and daily, also with the history switched off: expired versions must go,
 * including those of accounts that no longer write. It only ever deletes, it activates nothing.
 */
/** Login and registration counters are only needed for their window; a failed run waits for tomorrow. */
async function runRateLimitPurge(): Promise<void> {
  if (!isLedgerGateOpen()) return;
  try {
    const purged = await purgeExpiredLimits();
    if (purged > 0) console.info(`[rate-limit] removed ${purged} expired counters`);
  } catch (error) {
    console.error(`[rate-limit] removing expired counters failed (${failureCode(error)})`);
  }
}

export function startHistoryPurge(): void {
  if (started) return;
  started = true;
  const run = () => {
    void runHistoryPurge();
    runDeletionLedgerPurge();
    void runRateLimitPurge();
  };
  run();
  setInterval(run, DAY_MS).unref();
  // T-1: unconfirmed registrations go at the latest after 7 days, so this runs every 15 minutes.
  void runUnverifiedAccountPurge();
  setInterval(() => void runUnverifiedAccountPurge(), UNVERIFIED_PURGE_INTERVAL_MS).unref();
}
