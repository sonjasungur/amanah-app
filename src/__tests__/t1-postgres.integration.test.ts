import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// T-1 against a REAL PostgreSQL (Fable M3). Runs only with AMANAH_PG_TEST_URL pointing at a throw-away database
// with all migrations applied (scripts/testing/t1-postgres-run.sh starts one in a container and removes it).
// Never point this at a database with real data: it creates and deletes accounts.
const URL = process.env.AMANAH_PG_TEST_URL;
const DAY = 864e5;

describe.runIf(URL)("T-1 Postgres path (deleteUnverifiedUser / listUnverifiedRegistrations)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let prisma: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let repo: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let purge: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let limitKey: any;
  const NOW = new Date();

  beforeAll(async () => {
    expect(new globalThis.URL(URL!).pathname).toMatch(/t1test/); // refuses anything but the throw-away database
    vi.stubEnv("DATABASE_URL", URL!);
    vi.stubEnv("AMANAH_SERVER_STORAGE", "postgres");
    ({ prisma } = await import("@/lib/server/prisma"));
    const { PostgresRepository } = await import("@/lib/server/repository/postgres-repository");
    repo = new PostgresRepository();
    ({ purgeUnverifiedAccounts: purge } = await import("@/lib/server/unverified-account-purge"));
    ({ limitKey } = await import("@/lib/server/auth-rate-limit"));
    await prisma.$executeRawUnsafe("TRUNCATE users, auth_rate_limits CASCADE");
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
  });

  async function account(email: string, ageMs: number, opts: { verified?: boolean; legacy?: boolean } = {}) {
    const created = new Date(NOW.getTime() - ageMs);
    const user = await prisma.user.create({
      data: {
        email,
        name: "T1",
        passwordHash: "x",
        createdAt: created,
        emailVerifiedAt: opts.verified ? created : null,
        emailVerificationLegacyAt: opts.legacy ? created : null,
      },
    });
    await prisma.session.create({ data: { tokenHash: `s-${user.id}`, userId: user.id, expiresAt: new Date(NOW.getTime() + DAY) } });
    await prisma.authToken.create({ data: { tokenHash: `t-${user.id}`, userId: user.id, purpose: "verify_email", expiresAt: new Date(NOW.getTime() + DAY) } });
    await prisma.consentRecord.create({ data: { userId: user.id, purpose: "server_storage", textVersion: "v1" } });
    await prisma.amanahData.create({ data: { userId: user.id, data: { $enc: "synthetic" } } });
    await prisma.amanahDataVersion.create({ data: { userId: user.id, seq: 1, changeType: "update", sizeBytes: 1, data: { $enc: "s" } } });
    for (const scope of ["register:email", "login:failed-address"]) {
      await prisma.authRateLimit.create({ data: { key: limitKey(scope, email), count: 1, windowStart: NOW } });
    }
    return user.id as string;
  }

  async function traces(id: string) {
    const where = { userId: id };
    return {
      user: await prisma.user.count({ where: { id } }),
      sessions: await prisma.session.count({ where }),
      tokens: await prisma.authToken.count({ where }),
      consents: await prisma.consentRecord.count({ where }),
      folder: await prisma.amanahData.count({ where }),
      versions: await prisma.amanahDataVersion.count({ where }),
    };
  }

  it("deletes only old unconfirmed new registrations, with every trace, and keeps all others", async () => {
    const old = await account("pg-old@test.invalid", 8 * DAY);
    const verified = await account("pg-verified@test.invalid", 30 * DAY, { verified: true });
    const legacy = await account("pg-legacy@test.invalid", 300 * DAY, { legacy: true });
    const young = await account("pg-young@test.invalid", 2 * DAY);

    expect((await repo.listUnverifiedRegistrations(new Date(NOW.getTime() - 7 * DAY + 30 * 60_000))).map((u: { id: string }) => u.id)).toEqual([old]);
    expect(await purge(repo, NOW)).toBe(1);

    expect(await traces(old)).toEqual({ user: 0, sessions: 0, tokens: 0, consents: 0, folder: 0, versions: 0 });
    for (const id of [verified, legacy, young]) {
      expect(await traces(id)).toEqual({ user: 1, sessions: 1, tokens: 1, consents: 1, folder: 1, versions: 1 });
    }
    const keys = (await prisma.authRateLimit.findMany({ select: { key: true } })).map((r: { key: string }) => r.key);
    expect(keys).not.toContain(limitKey("register:email", "pg-old@test.invalid"));
    expect(keys).not.toContain(limitKey("login:failed-address", "pg-old@test.invalid"));
    expect(keys).toContain(limitKey("register:email", "pg-young@test.invalid"));
  });

  it("boundary: created exactly at the cutoff is deleted, one second younger is kept", async () => {
    const cutoff = new Date(NOW.getTime() - 7 * DAY + 30 * 60_000);
    const at = await account("pg-at@test.invalid", NOW.getTime() - cutoff.getTime());
    const younger = await account("pg-younger@test.invalid", NOW.getTime() - cutoff.getTime() - 1000);
    expect(await repo.deleteUnverifiedUser(at, cutoff)).toBe(true);
    expect(await repo.deleteUnverifiedUser(younger, cutoff)).toBe(false);
    expect((await traces(younger)).user).toBe(1);
  });

  it("a confirmation committed first wins; a concurrent confirmation and deletion never leave half an account", async () => {
    const cutoff = new Date(NOW.getTime() - 7 * DAY + 30 * 60_000);
    const first = await account("pg-race1@test.invalid", 9 * DAY);
    await repo.markEmailVerified(first);
    expect(await repo.deleteUnverifiedUser(first, cutoff)).toBe(false);
    expect(await traces(first)).toEqual({ user: 1, sessions: 1, tokens: 1, consents: 1, folder: 1, versions: 1 });

    for (let i = 0; i < 5; i++) {
      const id = await account(`pg-race-par${i}@test.invalid`, 9 * DAY);
      const [deleted] = await Promise.all([repo.deleteUnverifiedUser(id, cutoff), repo.markEmailVerified(id)]);
      const t = await traces(id);
      if (deleted) expect(t).toEqual({ user: 0, sessions: 0, tokens: 0, consents: 0, folder: 0, versions: 0 });
      else {
        expect(t).toEqual({ user: 1, sessions: 1, tokens: 1, consents: 1, folder: 1, versions: 1 });
        expect((await prisma.user.findUnique({ where: { id } })).emailVerifiedAt).not.toBeNull();
      }
    }
  });

  it("an id that does not exist or is already gone answers false", async () => {
    expect(await repo.deleteUnverifiedUser("does-not-exist", new Date())).toBe(false);
  });
});
