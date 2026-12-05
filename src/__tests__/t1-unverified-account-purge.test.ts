import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeData } from "@/lib/domain/migration";
import { withDeletionLedger } from "@/lib/server/deletion-gate";
import { initLedger, pseudonymFor, readLedgerConfig, verifyLedger } from "@/lib/server/deletion-ledger";
import { getMemoryStore } from "@/lib/server/memory-store";
import { MemoryRepository } from "@/lib/server/repository/memory-repository";
import { translations, locales } from "@/lib/i18n/translations";
import {
  EMAIL_KEYED_LIMIT_SCOPES,
  purgeUnverifiedAccounts,
  UNVERIFIED_ACCOUNT_MAX_DAYS,
  UNVERIFIED_DELETION_RESERVE_MS,
  UNVERIFIED_PURGE_INTERVAL_MS,
  unverifiedCutoff,
} from "@/lib/server/unverified-account-purge";
import { deletionNoticeFor } from "@/lib/server/account-recovery";
import { formatDeletionDate, unverifiedDeletionFrom } from "@/lib/server/unverified-account-policy";

// T-1 (Owner 01.12.2026): unconfirmed registrations are deleted automatically after at most 7 days,
// with tokens, sessions, consents, folder data, history and e-mail-keyed rate-limit counters.

const DAY = 864e5;
const NOW = new Date("2026-12-01T12:00:00Z");
let repo: MemoryRepository;

function reset() {
  const s = getMemoryStore();
  s.users.clear();
  s.usersByEmail.clear();
  s.sessions.clear();
  s.amanahData.clear();
  s.consents = [];
  s.authTokens.clear();
  s.purchases = [];
  s.dataVersions = [];
}

async function account(email: string, ageMs: number, extra: { verified?: boolean; legacy?: boolean } = {}) {
  const user = await repo.registerUser(email, "testpass12345", "Test");
  if ("error" in user) throw new Error(user.error);
  const stored = getMemoryStore().users.get(user.id)!;
  stored.createdAt = new Date(NOW.getTime() - ageMs).toISOString();
  if (extra.verified) stored.emailVerifiedAt = NOW.toISOString();
  if (extra.legacy) stored.emailVerificationLegacyAt = new Date(NOW.getTime() - 100 * DAY).toISOString();
  await repo.createAuthToken(user.id, "verify_email", `hash-${user.id}`, new Date(NOW.getTime() + DAY));
  await repo.grantConsent(user.id, "server_storage", "v1");
  await repo.createSession(user.id);
  await repo.saveAmanahData(user.id, normalizeData({}));
  return user.id;
}

function traces(userId: string) {
  const s = getMemoryStore();
  return {
    user: s.users.has(userId),
    tokens: [...s.authTokens.values()].filter((t) => t.userId === userId).length,
    sessions: [...s.sessions.values()].filter((x) => x.userId === userId).length,
    consents: s.consents.filter((c) => c.userId === userId).length,
    folder: s.amanahData.has(userId),
    versions: s.dataVersions.filter((v) => v.userId === userId).length,
  };
}

beforeEach(() => {
  reset();
  repo = new MemoryRepository();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  reset();
});

describe("T-1 cutoff", () => {
  it("is 7 days minus two run intervals, so one delayed or failed run still keeps the 7 days (Fable N1)", () => {
    expect(UNVERIFIED_ACCOUNT_MAX_DAYS).toBe(7);
    expect(UNVERIFIED_PURGE_INTERVAL_MS).toBe(15 * 60 * 1000);
    expect(UNVERIFIED_DELETION_RESERVE_MS).toBe(2 * UNVERIFIED_PURGE_INTERVAL_MS);
    expect(NOW.getTime() - unverifiedCutoff(NOW).getTime()).toBe(7 * DAY - UNVERIFIED_DELETION_RESERVE_MS);
  });
});

describe("T-1 purge of unconfirmed registrations", () => {
  it("deletes an unconfirmed registration older than the cutoff with all its personal data", async () => {
    const old = await account("old@test.invalid", 7 * DAY);
    const clear = vi.fn(async () => undefined);
    expect(traces(old)).toMatchObject({ user: true, tokens: 1, sessions: 1, consents: 1, folder: true });
    expect(await purgeUnverifiedAccounts(repo, NOW, clear)).toBe(1);
    expect(traces(old)).toEqual({ user: false, tokens: 0, sessions: 0, consents: 0, folder: false, versions: 0 });
    expect(getMemoryStore().usersByEmail.has("old@test.invalid")).toBe(false);
    expect(clear.mock.calls).toEqual(EMAIL_KEYED_LIMIT_SCOPES.map((scope) => [scope, "old@test.invalid"]));
  });

  it("boundary: exactly at the cutoff is deleted, one millisecond younger is kept", async () => {
    const age = 7 * DAY - UNVERIFIED_DELETION_RESERVE_MS;
    const atCutoff = await account("at@test.invalid", age);
    const younger = await account("young@test.invalid", age - 1);
    await purgeUnverifiedAccounts(repo, NOW, async () => undefined);
    expect(traces(atCutoff).user).toBe(false);
    expect(traces(younger).user).toBe(true);
  });

  it("keeps confirmed accounts, legacy accounts and young registrations", async () => {
    const verified = await account("verified@test.invalid", 30 * DAY, { verified: true });
    const legacy = await account("legacy@test.invalid", 300 * DAY, { legacy: true });
    const fresh = await account("fresh@test.invalid", 2 * DAY);
    expect(await purgeUnverifiedAccounts(repo, NOW, async () => undefined)).toBe(0);
    for (const id of [verified, legacy, fresh]) expect(traces(id)).toMatchObject({ user: true, tokens: 1, folder: true });
  });

  it("a confirmation between listing and deleting wins (nothing deleted)", async () => {
    const id = await account("race@test.invalid", 8 * DAY);
    const racing = Object.create(repo) as MemoryRepository;
    racing.listUnverifiedRegistrations = async (cutoff) => {
      const list = await repo.listUnverifiedRegistrations(cutoff);
      await repo.markEmailVerified(id);
      return list;
    };
    expect(await purgeUnverifiedAccounts(racing, NOW, async () => undefined)).toBe(0);
    expect(traces(id).user).toBe(true);
  });

  it("the same address can register again afterwards", async () => {
    await account("again@test.invalid", 9 * DAY);
    await purgeUnverifiedAccounts(repo, NOW, async () => undefined);
    const again = await repo.registerUser("again@test.invalid", "testpass12345", "Neu");
    expect("error" in again).toBe(false);
  });

  it("logs counts only, never an address or id", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const id = await account("secret-address@test.invalid", 8 * DAY);
    await purgeUnverifiedAccounts(repo, NOW, async () => undefined);
    const logged = info.mock.calls.flat().join("\n");
    expect(logged).toContain("deleted 1");
    expect(logged).not.toContain("secret-address");
    expect(logged).not.toContain(id);
  });

  it("one failing account does not stop the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const a = await account("a@test.invalid", 8 * DAY);
    const b = await account("b@test.invalid", 8 * DAY);
    const flaky = Object.create(repo) as MemoryRepository;
    flaky.deleteUnverifiedUser = async (userId, cutoff) => {
      if (userId === a) throw new Error("db");
      return repo.deleteUnverifiedUser(userId, cutoff);
    };
    expect(await purgeUnverifiedAccounts(flaky, NOW, async () => undefined)).toBe(1);
    expect(traces(a).user).toBe(true);
    expect(traces(b).user).toBe(false);
  });
});

describe("T-1 deletion ledger (restore must not bring the account back)", () => {
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), "t1-ledger-"));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const config = () =>
    readLedgerConfig({
      AMANAH_DELETION_LEDGER: "required",
      AMANAH_DELETION_LEDGER_DIR: join(base, "ledger"),
      AMANAH_DELETION_LEDGER_HEAD: join(base, "other", "head.json"),
      AMANAH_DELETION_LEDGER_KEYS: `a:${Buffer.alloc(32, 1).toString("base64")}`,
      AMANAH_BACKUP_MAX_RETENTION_DAYS: "30",
    } as unknown as NodeJS.ProcessEnv);

  it("records an account deletion for each removed registration, pseudonymised", async () => {
    const c = config();
    initLedger(c);
    const id = await account("ledger@test.invalid", 8 * DAY);
    await purgeUnverifiedAccounts(withDeletionLedger(repo, c), NOW, async () => undefined);
    const entries = verifyLedger(c);
    expect(entries.map((e) => e.type)).toEqual(["genesis", "account_deleted"]);
    const raw = readFileSync(join(base, "ledger", "deletions.jsonl"), "utf8");
    expect(raw).toContain(pseudonymFor(c, id));
    expect(raw).not.toContain(id);
    expect(raw).not.toContain("ledger@test.invalid");
  });

  it("cancels the record when the account was confirmed meanwhile", async () => {
    const c = config();
    initLedger(c);
    const id = await account("confirmed@test.invalid", 8 * DAY);
    await repo.markEmailVerified(id);
    const wrapped = withDeletionLedger(repo, c);
    expect(await wrapped.deleteUnverifiedUser(id, unverifiedCutoff(NOW))).toBe(false);
    expect(verifyLedger(c).map((e) => e.type)).toEqual(["genesis", "account_deleted", "cancelled"]);
    expect(traces(id).user).toBe(true);
  });
});

describe("T-1 notice at registration", () => {
  it("exists in every language and names the 7 days", () => {
    for (const locale of locales) {
      const text = translations[locale]["auth.registerDeletionNotice"];
      expect(text, locale).toBeTruthy();
      expect(text, locale).toMatch(/7|٧/);
    }
    expect(translations.de["auth.registerDeletionNotice"]).toBe(
      "Bestätige deine E-Mail innerhalb von 7 Tagen, sonst wird die Registrierung gelöscht.",
    );
  });

  it("is shown on the registration form and the check-your-inbox card", () => {
    const form = readFileSync("src/components/auth/auth-form.tsx", "utf8");
    expect(form.match(/auth\.registerDeletionNotice/g)?.length).toBe(2);
  });

  it("the confirmation mail names the concrete deletion date for new registrations (Fable N2)", () => {
    const createdAt = "2026-12-01T10:00:00.000Z";
    const notice = deletionNoticeFor({ createdAt, emailVerificationLegacyAt: null });
    expect(notice).toContain("Bestätige deine E-Mail innerhalb von 7 Tagen, sonst wird die Registrierung gelöscht");
    expect(formatDeletionDate(unverifiedDeletionFrom(createdAt))).toBe("08.12.2026, 10:30 Uhr");
    expect(notice).toContain("ab 08.12.2026, 10:30 Uhr");
  });

  it("legacy accounts get no deletion threat in the mail (Fable M2)", () => {
    expect(deletionNoticeFor({ createdAt: "2026-01-01T00:00:00.000Z", emailVerificationLegacyAt: "2026-11-01T00:00:00.000Z" })).toBe("");
  });

  it("the purge runs every 15 minutes from the server start", () => {
    const purge = readFileSync("src/lib/server/history-purge.ts", "utf8");
    expect(purge).toContain("setInterval(() => void runUnverifiedAccountPurge(), UNVERIFIED_PURGE_INTERVAL_MS)");
  });
});

describe("T-1 confirmation mail and confirmation route (Fable M2, N3)", () => {
  it("new registration: mail with deletion date; legacy account: mail without deletion notice", async () => {
    const { sendVerificationMail } = await import("@/lib/server/account-recovery");
    const { clearOutbox, readOutbox } = await import("@/lib/server/mailer");
    clearOutbox();
    const fresh = await account("mail-new@test.invalid", DAY);
    const legacy = await account("mail-legacy@test.invalid", 300 * DAY, { legacy: true });
    await sendVerificationMail(repo, getMemoryStore().users.get(fresh)!);
    await sendVerificationMail(repo, getMemoryStore().users.get(legacy)!);
    const newMail = readOutbox("mail-new@test.invalid").at(-1)!.text;
    const legacyMail = readOutbox("mail-legacy@test.invalid").at(-1)!.text;
    expect(newMail).toContain("sonst wird die Registrierung gelöscht (ohne Bestätigung ab ");
    expect(legacyMail).not.toMatch(/gelöscht|7 Tagen/);
    expect(legacyMail).toContain("Wenn du diese E-Mail nicht angefordert hast");
  });
});
