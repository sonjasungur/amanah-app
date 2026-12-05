import {
  UNVERIFIED_ACCOUNT_MAX_DAYS,
  UNVERIFIED_DELETION_RESERVE_MS,
  UNVERIFIED_PURGE_INTERVAL_MS,
  unverifiedCutoff,
} from "./unverified-account-policy";
import { clearLimit } from "./auth-rate-limit";
import { emailKey } from "./account-recovery";
import { failureCode } from "./purge-failure";
import { isLedgerGateOpen } from "./ledger-readiness";
import { getServerRepository } from "./repository";
import type { ServerRepository } from "./repository/types";

/**
 * T-1 (Owner 01.12.2026): unconfirmed registrations are deleted automatically, at the latest
 * 7 days after the registration — the account, its confirmation tokens, sessions, consents, folder
 * data and history (deleteUnverifiedUser), and the rate-limit counters keyed by its e-mail address.
 * Counters keyed by address AND client (login:email-client, login:failed-pair) cannot be derived
 * without the client address; they expire on their own after at most one day (purgeExpiredLimits).
 *
 * "At the latest": timing and reserve are defined in unverified-account-policy.ts.
 * Accounts from before e-mail confirmation existed (legacy) are never touched here.
 */

export { UNVERIFIED_ACCOUNT_MAX_DAYS, UNVERIFIED_DELETION_RESERVE_MS, UNVERIFIED_PURGE_INTERVAL_MS, unverifiedCutoff };

/** Rate-limit scopes whose subject is the normalised e-mail address alone. */
export const EMAIL_KEYED_LIMIT_SCOPES = [
  "login:email",
  "login:failed-address",
  "register:email",
  "reset:email",
  "verify-resend:email",
] as const;

/** Logs counts only, never an address or account id. Returns how many accounts were deleted. */
export async function purgeUnverifiedAccounts(
  repo: ServerRepository = getServerRepository(),
  now: Date = new Date(),
  clear: (scope: string, subject: string) => Promise<void> = (scope, subject) => clearLimit({ scope, subject }),
): Promise<number> {
  const cutoff = unverifiedCutoff(now);
  const candidates = await repo.listUnverifiedRegistrations(cutoff);
  let deleted = 0;
  let failed = 0;
  for (const candidate of candidates) {
    try {
      if (!(await repo.deleteUnverifiedUser(candidate.id, cutoff))) continue;
      deleted++;
      for (const scope of EMAIL_KEYED_LIMIT_SCOPES) await clear(scope, emailKey(candidate.email));
    } catch (error) {
      failed++;
      console.error(`[unverified-accounts] deleting one account failed (${failureCode(error)}), next try in 15 minutes`);
    }
  }
  if (deleted > 0) console.info(`[unverified-accounts] deleted ${deleted} unconfirmed registrations older than ${UNVERIFIED_ACCOUNT_MAX_DAYS} days`);
  if (failed > 0) console.error(`[unverified-accounts] ${failed} deletions failed`);
  return deleted;
}

export async function runUnverifiedAccountPurge(): Promise<void> {
  if (!isLedgerGateOpen()) return; // restore lock: no job with personal data before the reconciliation
  try {
    await purgeUnverifiedAccounts();
  } catch (error) {
    console.error(`[unverified-accounts] run failed (${failureCode(error)}), next try in 15 minutes`);
  }
}
