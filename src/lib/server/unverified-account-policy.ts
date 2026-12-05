/**
 * T-1 (Owner 01.12.2026): when an unconfirmed new registration is deleted. Shared by the purge and by the
 * confirmation mail, so the date in the mail and the deletion agree.
 *
 * The purge runs every UNVERIFIED_PURGE_INTERVAL_MS and deletes everything created at or before
 * now − 7 days + UNVERIFIED_DELETION_RESERVE_MS. The reserve covers two run intervals, so one delayed or
 * failed run still keeps the 7 days (Fable N1). Deletion therefore happens between 7 days − 30 min and
 * 7 days − 15 min after the registration while the application runs.
 */
export const UNVERIFIED_ACCOUNT_MAX_DAYS = 7;
export const UNVERIFIED_PURGE_INTERVAL_MS = 15 * 60 * 1000;
export const UNVERIFIED_DELETION_RESERVE_MS = 2 * UNVERIFIED_PURGE_INTERVAL_MS;
const DAY_MS = 24 * 60 * 60 * 1000;

export function unverifiedCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - UNVERIFIED_ACCOUNT_MAX_DAYS * DAY_MS + UNVERIFIED_DELETION_RESERVE_MS);
}

/** The moment from which the purge may delete an unconfirmed registration created at `createdAt`. */
export function unverifiedDeletionFrom(createdAt: Date | string): Date {
  return new Date(new Date(createdAt).getTime() + UNVERIFIED_ACCOUNT_MAX_DAYS * DAY_MS - UNVERIFIED_DELETION_RESERVE_MS);
}

/** "08.12.2026, 14:05 Uhr" in German time, for mails. */
export function formatDeletionDate(date: Date): string {
  const text = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  return `${text} Uhr`;
}
