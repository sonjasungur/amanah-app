import { spawnSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Real restore with the deletion ledger against a throw-away PostgreSQL (owner order 01.12.2026, item 4).
// Runs only via scripts/testing/t1-postgres-run.sh (AMANAH_PG_TEST_URL, AMANAH_PG_TEST_CONTAINER).
// Flow: account created → backup → account deleted (ledger) → restore → the account does not come back.
// Variant: manual psql restore without any script → the app-start reconciliation deletes it again.
const URL = process.env.AMANAH_PG_TEST_URL;
const CONTAINER = process.env.AMANAH_PG_TEST_CONTAINER;
const KEY = Buffer.alloc(32, 7).toString("base64"); // synthetic test key, throw-away database only

describe.runIf(URL && CONTAINER)("deletion ledger: real restore in an isolated PostgreSQL", () => {
  const base = mkdtempSync(join(tmpdir(), "ledger-restore-"));
  // describe bodies are collected even when skipped: no parsing without a database URL
  const db = URL ? new globalThis.URL(URL) : null;
  const user = db ? decodeURIComponent(db.username) : "";
  const name = db ? db.pathname.slice(1) : "";
  const ledgerEnv: Record<string, string> = {
    AMANAH_DELETION_LEDGER: "required",
    AMANAH_DELETION_LEDGER_DIR: join(base, "ledger"),
    AMANAH_DELETION_LEDGER_HEAD: join(base, "head", "head.json"),
    AMANAH_DELETION_LEDGER_WATERMARK: join(base, "mark", "watermark.json"),
    AMANAH_DELETION_LEDGER_KEYS: `t:${KEY}`,
    AMANAH_BACKUP_MAX_RETENTION_DAYS: "30",
    // external reference (file adapter, tests only): restore detection by database generation, not by time
    AMANAH_DELETION_LEDGER_REFERENCE: "file",
    AMANAH_DELETION_LEDGER_REFERENCE_FILE: join(base, "external", "reference.json"),
    AMANAH_DELETION_LEDGER_REFERENCE_FILE_ALLOWED: "yes",
    AMANAH_DELETION_LEDGER_REFERENCE_INSTANCE: "t1test",
  };
  let backup = "";
  let keepId = "";
  let goneId = "";
  const pwId = "restore-password";

  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> => {
    const c = new pg.Client({ connectionString: URL });
    await c.connect();
    try {
      return (await c.query(text, params)).rows as T[];
    } finally {
      await c.end();
    }
  };
  const docker = (args: string[], input?: Buffer) => spawnSync("docker", args, { input, maxBuffer: 64 * 1024 * 1024 });
  const manualRestore = () => {
    // what an operator might do by hand: no script, no lock, no replay
    expect(docker(["exec", CONTAINER!, "dropdb", "--if-exists", "--force", "-U", user, name]).status).toBe(0);
    expect(docker(["exec", CONTAINER!, "createdb", "-U", user, name]).status).toBe(0);
    const dump = spawnSync("gunzip", ["-c", backup], { maxBuffer: 64 * 1024 * 1024 }).stdout;
    expect(docker(["exec", "-i", CONTAINER!, "psql", "-q", "-U", user, "-d", name, "-v", "ON_ERROR_STOP=1"], dump).status).toBe(0);
  };
  // dropdb --force ends every connection: the app client is closed and forgotten, the next import builds a new one.
  const dropPrisma = async () => {
    const holder = globalThis as unknown as { prisma?: { $disconnect(): Promise<void> } };
    await holder.prisma?.$disconnect().catch(() => undefined);
    holder.prisma = undefined;
  };
  const exists = async (id: string) => (await sql<{ n: number }>("SELECT count(*)::int AS n FROM users WHERE id = $1", [id]))[0].n === 1;

  beforeAll(async () => {
    expect(name).toMatch(/t1test/); // refuses anything but the throw-away database
    vi.stubEnv("DATABASE_URL", URL!);
    vi.stubEnv("AMANAH_SERVER_STORAGE", "postgres");
    for (const [k, v] of Object.entries(ledgerEnv)) vi.stubEnv(k, v);
    await sql("TRUNCATE users CASCADE");
    await sql("DELETE FROM deletion_ledger_anchor");
    // first switch-on: the ledger is created once by the operator tool, never by the application
    const init = spawnSync("node", ["scripts/deletion-ledger.mjs", "init"], {
      env: { ...process.env, ...ledgerEnv, DATABASE_URL: URL!, AMANAH_LEDGER_INIT: "yes" },
      encoding: "utf8",
    });
    expect(init.status, init.stderr).toBe(0);
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await enforceDeletionLedger(); // the start: signed anchor with time, heartbeat
    const created = new Date(Date.now() - 3600_000);
    keepId = "restore-keep";
    goneId = "restore-gone";
    for (const id of [keepId, goneId, pwId]) {
      await sql("INSERT INTO users (id, email, name, password_hash, created_at, updated_at, email_verified_at) VALUES ($1, $2, 'R', 'old-hash', $3, now(), $3)", [
        id,
        `${id}@test.invalid`,
        created,
      ]);
      await sql("INSERT INTO sessions (id, token_hash, user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')", [`s-${id}`, `h-${id}`, id]);
    }
    await enforceDeletionLedger("periodic"); // anchor written right before the backup, as every 15 minutes
    // backup taken now, named like the production backups (local time)
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    backup = join(base, `amanah_${name}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.sql.gz`);
    const dump = docker(["exec", CONTAINER!, "pg_dump", "-U", user, "-d", name, "--no-owner", "--no-acl"]);
    expect(dump.status).toBe(0);
    writeFileSync(backup, spawnSync("gzip", ["-c"], { input: dump.stdout, maxBuffer: 64 * 1024 * 1024 }).stdout);
    await new Promise((r) => setTimeout(r, 1100));
    // after the backup: one account deleted and one password changed, both through the application path
    const { getServerRepository, resetServerRepository } = await import("@/lib/server/repository");
    resetServerRepository();
    await getServerRepository().deleteUser(goneId);
    await getServerRepository().updatePassword(pwId, "new-password-after-backup");
    expect(await exists(goneId)).toBe(false);
    await dropPrisma();
  }, 120_000);

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  });

  it("restore-with-deletions.sh: the deleted account does not come back, the kept one does", () => {
    const envFile = join(base, "restore.env");
    writeFileSync(envFile, `POSTGRES_USER=${user}\nPOSTGRES_DB=${name}\n` + Object.entries(ledgerEnv).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
    const r = spawnSync("bash", ["scripts/restore-with-deletions.sh", backup], {
      env: { ...process.env, ...ledgerEnv, ENV_FILE: envFile, POSTGRES_CONTAINER: CONTAINER!, DATABASE_URL: URL!, RESTORE_CONFIRM: "RESTORE", APP_CONTAINER: "no-such-app-container" },
      encoding: "utf8",
      timeout: 180_000,
    });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('deletions applied: {"accounts":1');
    expect(r.stdout).toContain("unlocked");
  }, 200_000);

  it("after the scripted restore: deleted account absent, kept account present, old password unusable, sessions gone, anchor signed", async () => {
    expect(await exists(goneId)).toBe(false);
    expect(await exists(keepId)).toBe(true);
    const [pw] = await sql<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [pwId]);
    expect(pw.password_hash).toBe("!restore-reset-required");
    expect((await sql<{ n: number }>("SELECT count(*)::int AS n FROM sessions"))[0].n).toBe(0);
    const [anchor] = await sql<{ mac: string | null }>("SELECT mac FROM deletion_ledger_anchor WHERE id = 1");
    expect(anchor.mac).toMatch(/^t\.\d+\./);
  });

  it("replay with a wrong backup time (renamed file) is refused", () => {
    const r = spawnSync("node", ["scripts/deletion-ledger.mjs", "replay", "--backup-taken-at=2020-01-01T00:00:00Z"], {
      env: { ...process.env, ...ledgerEnv, DATABASE_URL: URL! },
      encoding: "utf8",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("backup_time_mismatch");
  });

  it("manual psql restore (no script): the account is back until the app-start reconciliation deletes it again", async () => {
    manualRestore();
    expect(await exists(goneId)).toBe(true); // brought back by hand
    vi.resetModules();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    const result = await enforceDeletionLedger(); // what instrumentation.ts runs before the gate opens
    expect(result.accounts).toBe(1);
    expect(await exists(goneId)).toBe(false);
    expect(await exists(keepId)).toBe(true);
    await dropPrisma();
  }, 120_000);

  it("manual restore while the app runs: the periodic reconciliation deletes it again and raises ALARM", async () => {
    manualRestore();
    expect(await exists(goneId)).toBe(true);
    vi.resetModules();
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((m: string) => void errors.push(m));
    const { reconcileDeletionLedger } = await import("@/lib/server/deletion-gate");
    const exit = vi.fn() as unknown as (code: number) => never;
    await reconcileDeletionLedger(exit);
    spy.mockRestore();
    expect(exit).not.toHaveBeenCalled();
    expect(errors.join("\n")).toContain("[deletion-ledger] ALARM deleted data reappeared and was deleted again");
    expect(errors.join("\n")).toContain('"restored":true');
    expect(await exists(goneId)).toBe(false);
    await dropPrisma();
  }, 120_000);

  it("watchdog: a manual restore under the running application is noticed within one look, gate closed, deleted again (NP2-M2)", async () => {
    vi.resetModules();
    const gate = await import("@/lib/server/deletion-gate");
    const { openLedgerGate } = await import("@/lib/server/ledger-readiness");
    openLedgerGate(); // as after the start-up reconciliation
    expect(await gate.watchDatabaseState()).toBe("ok"); // remembers the current state
    manualRestore();
    expect(await exists(goneId)).toBe(true);
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((m: string) => void errors.push(m));
    const exit = vi.fn() as unknown as (code: number) => never;
    expect(await gate.ensureDatabaseCurrent(exit)).toBe(false); // the very next request, no cache window
    spy.mockRestore();
    expect(errors.join("\n")).toContain("database set back under the running application");
    expect(exit).not.toHaveBeenCalled();
    expect(await exists(goneId)).toBe(false);
    await dropPrisma();
  });

  it("an anchor row copied from the current database into a restored older one is refused (NP2-H3)", async () => {
    const [current] = await sql<{ epoch: number; seq: number; mac: string }>("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
    manualRestore(); // old database, old sequence value
    await sql("UPDATE deletion_ledger_anchor SET epoch = $1, seq = $2, mac = $3 WHERE id = 1", [current.epoch, current.seq, current.mac]);
    vi.resetModules();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await expect(enforceDeletionLedger()).rejects.toThrow("anchor_transplanted");
    await dropPrisma();
    // back to a consistent state for the next cases: replay through the operator tool
    manualRestore();
    vi.resetModules();
    const again = await import("@/lib/server/deletion-gate");
    await again.enforceDeletionLedger();
    await dropPrisma();
  });

  it("the anchor is written forward only: a smaller position never overwrites a larger one (NP2-H1)", async () => {
    const { ANCHOR_SQL } = await import("@/lib/server/deletion-ledger");
    const [before] = await sql<{ epoch: number; seq: number; mac: string }>("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
    await sql(ANCHOR_SQL, [before.epoch, 1, "t.0.0.x"]);
    const [after] = await sql<{ epoch: number; seq: number; mac: string }>("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
    expect(after).toEqual(before);
  });

  it("switching the ledger off does not help: a database with anchor refuses to start without ledger (NP2-H1)", async () => {
    vi.stubEnv("AMANAH_DELETION_LEDGER", "");
    vi.resetModules();
    const { refuseIfLedgerSwitchedOff } = await import("@/lib/server/deletion-gate");
    await expect(refuseIfLedgerSwitchedOff()).rejects.toThrow("ledger_disabled");
    vi.stubEnv("AMANAH_DELETION_LEDGER", "required");
    await dropPrisma();
  });

  it("init refuses next to a database anchor (a lost ledger is not a first start); sign-anchor needs an external copy", () => {
    const fresh = mkdtempSync(join(tmpdir(), "ledger-reinit-"));
    const otherEnv = {
      ...ledgerEnv,
      AMANAH_DELETION_LEDGER_DIR: join(fresh, "l"),
      AMANAH_DELETION_LEDGER_HEAD: join(fresh, "h", "head.json"),
      AMANAH_DELETION_LEDGER_WATERMARK: join(fresh, "m", "w.json"),
    };
    const init = spawnSync("node", ["scripts/deletion-ledger.mjs", "init"], {
      env: { ...process.env, ...otherEnv, DATABASE_URL: URL!, AMANAH_LEDGER_INIT: "yes" },
      encoding: "utf8",
    });
    expect(init.status).not.toBe(0);
    expect(init.stderr).toContain("anchor_exists");
    const sign = spawnSync("node", ["scripts/deletion-ledger.mjs", "sign-anchor"], {
      env: { ...process.env, ...ledgerEnv, DATABASE_URL: URL!, AMANAH_LEDGER_REPAIR: "yes" },
      encoding: "utf8",
    });
    expect(sign.status).toBe(2);
    expect(sign.stderr).toContain("--external");
    rmSync(fresh, { recursive: true, force: true });
  });

  it("a database without anchor next to the existing ledger (backup from before the ledger) is refused", async () => {
    const [saved] = await sql<{ epoch: number; seq: number; mac: string }>("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
    await sql("DELETE FROM deletion_ledger_anchor");
    vi.resetModules();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await expect(enforceDeletionLedger()).rejects.toThrow("anchor_missing");
    await dropPrisma();
    await sql("INSERT INTO deletion_ledger_anchor (id, epoch, seq, mac) VALUES (1, $1, $2, $3)", [saved.epoch, saved.seq, saved.mac]);
  });

  it("a manual restore of a backup older than the ledger covers is refused at start", async () => {
    // the ledger is purged as it would be 40 days later: it no longer covers the backup's time
    const { readLedgerConfig, purgeLedger } = await import("@/lib/server/deletion-ledger");
    const c = readLedgerConfig(ledgerEnv as unknown as NodeJS.ProcessEnv);
    purgeLedger(c, new Date(Date.now() + 40 * 86400_000));
    manualRestore();
    vi.resetModules();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await expect(enforceDeletionLedger()).rejects.toThrow("backup_not_covered");
    await dropPrisma();
  });

  it("a restored database with a forged (unsigned) anchor is refused", async () => {
    await sql("UPDATE deletion_ledger_anchor SET mac = NULL WHERE id = 1");
    vi.resetModules();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await expect(enforceDeletionLedger()).rejects.toThrow("anchor_unsigned");
    await dropPrisma();
  });
});
