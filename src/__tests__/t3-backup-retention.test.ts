import { spawnSync } from "child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { randomBytes } from "crypto";
import { gzipSync } from "zlib";
import { afterAll, describe, expect, it } from "vitest";
import { initLedger, pseudonymFor, readLedgerConfig, recordDeletion, replayDeletions, verifyLedger } from "@/lib/server/deletion-ledger";

// T-3 (Owner 01.12.2026): backups at most 30 days, no "keep the 7 newest" rule, exact limit from the
// file name, deletion only with a current (< 26 h) and restore-proven backup, own files only.
// Shell scripts run in temporary directories only.

const REPO = process.cwd();
const RETENTION = join(REPO, "deploy/production/backup-retention.sh");
const OWNER = join(REPO, "scripts/owner-backup-retention.sh");
const H = 3600;
const D = 86400;
const NOW = Math.floor(Date.UTC(2026, 11, 1, 3, 20, 0) / 1000); // 01.12.2026 03:20:00 UTC
const dirs: string[] = [];
const scratch = (p = "t3-") => {
  const d = mkdtempSync(join(tmpdir(), p));
  dirs.push(d);
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** amanah_<db>_YYYYMMDD_HHMMSS.sql.gz.age for "NOW minus ageSeconds" (UTC). */
function nameFor(ageSeconds: number, db = "amanah"): string {
  const t = new Date((NOW - ageSeconds) * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `amanah_${db}_${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}_${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}.sql.gz.age`;
}
const AGE_BODY = Buffer.concat([Buffer.from("age-encryption.org/v1\n"), Buffer.alloc(400, 7)]);

function backupDir(files: string[]): string {
  const dir = scratch();
  for (const f of files) writeFileSync(join(dir, f), AGE_BODY);
  return dir;
}

function proof(dir: string, backup: string, dateEpoch: number): string {
  const p = join(dir, "..", `${backup}.proof-${Math.random().toString(36).slice(2)}`);
  writeFileSync(p, `date=${new Date(dateEpoch * 1000).toISOString()}\nbackup=${backup}\nresult=1|1|x|10\n`);
  return p;
}

function retention(dir: string, env: Record<string, string> = {}, args: string[] = []) {
  return spawnSync("bash", [RETENTION, dir, ...args], {
    // exact-boundary tests run without reserve; the default reserve has its own test
    env: { PATH: process.env.PATH ?? "", TZ: "UTC", RETENTION_NOW: String(NOW), RETENTION_RESERVE_HOURS: "0", ...env } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
  });
}

const fresh = nameFor(5 * 60); // the backup of this night, 5 minutes old
const kept = [nameFor(D), nameFor(29 * D), nameFor(30 * D - 1)];
const expired = [nameFor(30 * D), nameFor(30 * D + 1), nameFor(45 * D), nameFor(400 * D)];

describe("T-3 deploy/production/backup-retention.sh", () => {
  it("removes exactly the backups aged 30 days or more, keeps younger ones, no 'keep 7 newest'", () => {
    const dir = backupDir([fresh, ...kept, ...expired]);
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) });
    expect(r.status, r.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([fresh, ...kept].sort());
    expect(r.stdout).toContain("kept 4, removed 4");
  });

  it("takes the age from the file name, not from the mtime", () => {
    const dir = backupDir([fresh, nameFor(31 * D), nameFor(2 * D)]);
    utimesSync(join(dir, nameFor(31 * D)), NOW, NOW); // touched today, still 31 days old by name
    utimesSync(join(dir, nameFor(2 * D)), NOW - 90 * D, NOW - 90 * D); // old mtime, young by name
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) });
    expect(r.status, r.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([fresh, nameFor(2 * D)].sort());
  });

  it("never touches anything but the strict own name pattern of the configured database", () => {
    const foreign = [
      nameFor(90 * D, "amanah_staging"), // other database of the same app
      "gemeinsam_prod_20250101_031500.sql.gz.age", // other project
      "altbestand-klartext-20261103.tar.gz.age", // old archive: inventory only
      `${nameFor(90 * D)}.tmp`,
      nameFor(90 * D).replace(".age", ""), // unencrypted name
      "amanah_amanah_2025010_031500.sql.gz.age", // malformed stamp
      "amanah_amanah_20251399_031500.sql.gz.age", // impossible date
      "README.txt",
    ];
    const dir = backupDir([fresh, ...foreign]);
    mkdirSync(join(dir, "sub"));
    writeFileSync(join(dir, "sub", nameFor(90 * D)), AGE_BODY);
    const outside = scratch();
    writeFileSync(join(outside, "target"), "keep me");
    symlinkSync(join(outside, "target"), join(dir, nameFor(60 * D)));
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("removed 0");
    for (const f of [...foreign, nameFor(60 * D)]) expect(existsSync(join(dir, f)), f).toBe(true);
    expect(existsSync(join(dir, "sub", nameFor(90 * D)))).toBe(true);
    expect(readFileSync(join(outside, "target"), "utf8")).toBe("keep me");
  });

  it("staging database name selects only staging files", () => {
    const sFresh = nameFor(300, "amanah_staging");
    const dir = backupDir([sFresh, nameFor(40 * D, "amanah_staging"), nameFor(40 * D)]);
    const r = retention(dir, { RETENTION_DB: "amanah_staging", RETENTION_PROOFS: proof(dir, sFresh, NOW - 10) }, ["7"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([sFresh, nameFor(40 * D)].sort());
  });

  describe("deletes nothing (exit 3) without a current, restore-proven backup", () => {
    const old = nameFor(40 * D);
    const cases: Array<[string, () => { dir: string; env: Record<string, string> }]> = [
      ["no proof file configured", () => ({ dir: backupDir([fresh, old]), env: {} })],
      ["proof file missing", () => ({ dir: backupDir([fresh, old]), env: { RETENTION_PROOFS: "/nonexistent/state.ok" } })],
      [
        "proof names an older backup",
        () => {
          const dir = backupDir([fresh, old, nameFor(D + 2 * H)]);
          return { dir, env: { RETENTION_PROOFS: proof(dir, nameFor(D + 2 * H), NOW - D) } };
        },
      ],
      [
        "proof dated before the backup was taken",
        () => {
          const dir = backupDir([fresh, old]);
          return { dir, env: { RETENTION_PROOFS: proof(dir, fresh, NOW - 10 * 60) } };
        },
      ],
      [
        "proof dated in the future",
        () => {
          const dir = backupDir([fresh, old]);
          return { dir, env: { RETENTION_PROOFS: proof(dir, fresh, NOW + H) } };
        },
      ],
      [
        "newest backup older than 26 h",
        () => {
          const stale = nameFor(26 * H);
          const dir = backupDir([stale, old]);
          return { dir, env: { RETENTION_PROOFS: proof(dir, stale, NOW - 60) } };
        },
      ],
      [
        "current backup not age-encrypted",
        () => {
          const dir = backupDir([old]);
          writeFileSync(join(dir, fresh), Buffer.alloc(500, 1));
          return { dir, env: { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) } };
        },
      ],
      [
        "current backup implausibly small",
        () => {
          const dir = backupDir([old]);
          writeFileSync(join(dir, fresh), "age-encryption.org/v1\n");
          return { dir, env: { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) } };
        },
      ],
    ];
    it.each(cases)("%s", (_label, setup) => {
      const { dir, env } = setup();
      const before = readdirSync(dir).sort();
      const r = retention(dir, env);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain("STOPPED, nothing removed");
      expect(readdirSync(dir).sort()).toEqual(before);
    });

    it("a current backup of 25 h 59 min with proof is accepted", () => {
      const b = nameFor(26 * H - 60);
      const dir = backupDir([b, old]);
      const r = retention(dir, { RETENTION_PROOFS: proof(dir, b, NOW - H) });
      expect(r.status, r.stderr).toBe(0);
      expect(readdirSync(dir)).toEqual([b]);
    });
  });

  it("refuses odd input: more than 30 days, the removed keep-min argument, missing directory", () => {
    const dir = backupDir([fresh, nameFor(40 * D)]);
    const env = { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) };
    expect(retention(dir, env, ["31"]).status).toBe(2);
    expect(retention(dir, env, ["0"]).status).toBe(2);
    expect(retention(dir, env, ["30", "7"]).status).toBe(2);
    expect(retention(join(dir, "nope"), env).status).toBe(2);
    expect(retention(dir, { ...env, RETENTION_DB: "x;rm" }).status).toBe(2);
    expect(readdirSync(dir)).toHaveLength(2);
  });

  it("dry run lists but keeps", () => {
    const dir = backupDir([fresh, nameFor(40 * D)]);
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60), RETENTION_DRY_RUN: "1" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`would remove ${nameFor(40 * D)}`);
    expect(readdirSync(dir)).toHaveLength(2);
  });

  it("default reserve of one run interval: with 30 days nothing is ever older than 30 days (Fable NP-M1)", () => {
    const at29 = nameFor(29 * D);
    const below29 = nameFor(29 * D - 1);
    const dir = backupDir([fresh, at29, below29]);
    const env = { RETENTION_PROOFS: proof(dir, fresh, NOW - 60) } as Record<string, string>;
    const r = spawnSync("bash", [RETENTION, dir], {
      env: { PATH: process.env.PATH ?? "", TZ: "UTC", RETENTION_NOW: String(NOW), ...env } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([fresh, below29].sort());
    expect(retention(dir, { ...env, RETENTION_RESERVE_HOURS: "48" }).status).toBe(2);
  });

  it("an unknown time zone name is an error, not silently UTC (Fable N5)", () => {
    const dir = backupDir([fresh, nameFor(40 * D)]);
    for (const tz of ["Europe/Berlinn", "Mars/Olympus", "../etc/passwd"]) {
      const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60), RETENTION_TZ: tz });
      expect(r.status, tz).toBe(2);
      expect(r.stderr).toContain("no known time zone");
    }
    expect(readdirSync(dir)).toHaveLength(2);
  });

  it("never removes the restore-proven backup, even with DAYS=1 (Fable M1)", () => {
    const proven = nameFor(D + 5 * 60); // yesterday's backup, restore-proven
    const today = nameFor(5 * 60); // tonight's backup, not yet proven
    const dir = backupDir([proven, today, nameFor(3 * D)]);
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, proven, NOW - D + H), RETENTION_FRESH_HOURS: "48" }, ["1"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([proven, today].sort());
  });

  it("warns about and keeps a name whose time is no valid local time (daylight-saving gap, Fable N5)", () => {
    const gap = "amanah_amanah_20260329_023000.sql.gz.age"; // 02:30 does not exist in Europe/Berlin on 29.03.2026
    const dir = backupDir([fresh, gap]);
    const r = retention(dir, { RETENTION_PROOFS: proof(dir, fresh, NOW - 60), RETENTION_TZ: "Europe/Berlin", RETENTION_NOW: String(NOW) });
    // fresh was named in UTC; in Berlin it is one hour younger, still current
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain(`WARNING kept ${gap}`);
    expect(existsSync(join(dir, gap))).toBe(true);
  });

  it("reads the time stamps in RETENTION_TZ, not in the zone of the machine (Fable N5)", () => {
    // Names carry Berlin time (UTC+1 in December): a Berlin name for true age A equals nameFor(A - 1 h).
    const expiredBerlin = nameFor(30 * D + 30 * 60 - H); // truly 30 days and 30 minutes old
    const freshBerlin = nameFor(5 * 60 - H); // truly 5 minutes old
    const run = (env: Record<string, string>) => {
      const dir = backupDir([expiredBerlin, freshBerlin]);
      const r = retention(dir, { TZ: "UTC", RETENTION_PROOFS: proof(dir, freshBerlin, NOW - 60), ...env });
      return { status: r.status, kept: existsSync(join(dir, expiredBerlin)) };
    };
    expect(run({ RETENTION_TZ: "Europe/Berlin" })).toEqual({ status: 0, kept: false }); // right zone: removed on time
    // Machine zone UTC: every name reads one hour too young (tonight's backup even lies in the future), nothing goes.
    expect(run({}).kept).toBe(true);
  });

  it("is wired into the production backup and the staging cron without the old rules", () => {
    const enc = readFileSync(join(REPO, "deploy/production/backup-encrypted.sh"), "utf8");
    expect(enc).toMatch(/"\$RETENTION" "\$BACKUP_DIR" "\$\{BACKUP_RETENTION_DAYS:-30\}"\n/);
    expect(enc).toContain("state-owner-restore.ok");
    expect(enc).toContain("state-retention.last");
    expect(enc).not.toMatch(/BACKUP_RETENTION_DAYS:-30\}" 7/);
    const cron = readFileSync(join(REPO, "scripts/staging-cron.sh"), "utf8");
    expect(cron).toContain("deploy/production/backup-retention.sh");
    expect(cron).not.toContain("-mtime");
    expect(cron).not.toMatch(/find [^\n]*-delete/);
    const own = readFileSync(RETENTION, "utf8");
    expect(own).not.toContain("-mtime");
    expect(own).not.toMatch(/KEEP|keep-min/);
  });
});

describe("T-3 scripts/owner-backup-retention.sh (owner computer)", () => {
  // A stand-in for age: drops the header line, so the "decrypted" stream is the gzip payload.
  function fakeAge(): string {
    const bin = scratch("t3-bin-");
    writeFileSync(join(bin, "age"), '#!/usr/bin/env bash\n[ "$1" = -d ] || exit 9\ntail -c +23\n');
    chmodSync(join(bin, "age"), 0o755);
    return join(bin, "age");
  }
  const dump = (complete: boolean) =>
    Buffer.concat([
      Buffer.from("age-encryption.org/v1\n"),
      gzipSync(`-- dump\n${randomBytes(1000).toString("hex")}\n${complete ? "--\n-- PostgreSQL database dump complete\n--\n" : "-- cut"}`),
    ]);
  function ownerDir(newestComplete: boolean) {
    const dir = scratch("t3-owner-");
    writeFileSync(join(dir, fresh), dump(newestComplete));
    for (const f of [nameFor(31 * D), nameFor(10 * D)]) writeFileSync(join(dir, f), dump(true));
    writeFileSync(join(dir, "altbestand-klartext-20261103.tar.gz.age"), AGE_BODY);
    writeFileSync(join(dir, "keyfile.txt"), "not a key");
    return dir;
  }
  const run = (args: string[]) =>
    spawnSync("bash", [OWNER, ...args], {
      env: { PATH: process.env.PATH ?? "", TZ: "UTC", WASIYYA_SERVER_TZ: "UTC", RETENTION_NOW: String(NOW), AGE_BIN: fakeAge(), HOME: scratch("t3-home-") } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });

  it("removes copies older than 30 days after the newest copy was checked complete, keeps other files", () => {
    const dir = ownerDir(true);
    const key = join(scratch(), "k");
    writeFileSync(key, "AGE-SECRET-KEY-1TEST\n");
    const r = run(["--key", key, dir]);
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(
      [fresh, nameFor(10 * D), "altbestand-klartext-20261103.tar.gz.age", "keyfile.txt", "SHA256SUMS"].sort(),
    );
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8")).not.toContain(nameFor(31 * D));
    expect(r.stdout).not.toContain("-- dump");
  });

  it("deletes nothing when the newest copy is incomplete or no key is given", () => {
    const dir = ownerDir(false);
    const key = join(scratch(), "k");
    writeFileSync(key, "AGE-SECRET-KEY-1TEST\n");
    const before = readdirSync(dir).sort();
    expect(run(["--key", key, dir]).status).toBe(3);
    expect(run([dir]).status).toBe(2);
    expect(readdirSync(dir).sort()).toEqual(before);
  });
});

describe("T-3 restore re-applies deletions (scripts/restore-with-deletions.sh)", () => {
  function sandbox(over: { ledger?: string; replayFails?: boolean; envText?: string; psName?: string } = {}) {
    const root = scratch("t3-restore-");
    mkdirSync(join(root, "scripts"));
    cpSync(join(REPO, "scripts/restore-with-deletions.sh"), join(root, "scripts/restore-with-deletions.sh"));
    cpSync(join(REPO, "scripts/restore-postgres.sh"), join(root, "scripts/restore-postgres.sh"));
    const bin = join(root, "bin");
    mkdirSync(bin);
    const log = join(root, "calls.log");
    const stub = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    stub("docker", `if [ "$1" = exec ] && [ "$2" = -i ]; then cat > /dev/null; fi; if [ "$1" = ps ]; then echo ${over.psName ?? "amanah-postgres"}; fi; exit 0`);
    stub("npx", "exit 0");
    stub(
      "node",
      over.replayFails
        ? 'case "$2" in replay) echo "✗ backup_not_covered" >&2; exit 1;; verify) echo "{}";; esac; exit 0'
        : 'case "$2" in replay) echo \'{"accounts":1,"folders":0,"versions":0,"consents":0}\';; verify) echo "{}";; esac; exit 0',
    );
    writeFileSync(join(root, ".env.production"), over.envText ?? `AMANAH_DELETION_LEDGER=${over.ledger ?? "required"}\nPOSTGRES_DB=amanah\n`);
    const backup = join(root, "amanah_amanah_20261101_031500.sql.gz");
    writeFileSync(backup, gzipSync("-- dump\n"));
    const env = { PATH: `${bin}:${process.env.PATH}`, TZ: "UTC", RESTORE_CONFIRM: "RESTORE", DATABASE_URL: "postgresql://test@127.0.0.1:1/test" };
    const run = (script = "restore-with-deletions.sh", extra: Record<string, string> = {}, input = "") =>
      spawnSync("bash", [join(root, "scripts", script), backup], { cwd: root, env: { ...env, ...extra } as unknown as NodeJS.ProcessEnv, encoding: "utf8", input });
    const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
    return { run, calls };
  }

  it("locks, verifies, restores, migrates, replays with the backup time from the file name, then unlocks", () => {
    const { run, calls } = sandbox();
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    // the check that the application is stopped runs first (docker ps), then the restore itself
    expect(calls()[0]).toMatch(/^docker ps/);
    const seq = calls().filter((c) => !c.startsWith("docker ps")).map((c) => c.split(" ").slice(0, 3).join(" "));
    const idx = (s: string) => seq.findIndex((c) => c.startsWith(s));
    expect(idx("node scripts/deletion-ledger.mjs lock")).toBe(0);
    expect(idx("node scripts/deletion-ledger.mjs verify")).toBeLessThan(idx("docker exec amanah-postgres"));
    expect(idx("npx prisma migrate")).toBeGreaterThan(idx("docker exec -i"));
    expect(idx("node scripts/deletion-ledger.mjs replay")).toBeGreaterThan(idx("npx prisma migrate"));
    expect(idx("node scripts/deletion-ledger.mjs unlock")).toBe(seq.length - 1);
    expect(calls().find((c) => c.includes("replay"))).toContain("--backup-taken-at=2026-11-01T03:15:00+00:00");
    expect(r.stdout).toContain('deletions applied: {"accounts":1');
  });

  it("a failed replay keeps the lock (the app must not start with deleted data back)", () => {
    const { run, calls } = sandbox({ replayFails: true });
    expect(run().status).not.toBe(0);
    expect(calls().some((c) => c.includes("deletion-ledger.mjs unlock"))).toBe(false);
  });

  it("refuses while the application container is running (default name amanah-app, NP-H3)", () => {
    const box = sandbox({ psName: "amanah-app" });
    const r = box.run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("application container is running");
    expect(box.calls().some((c) => c.includes("deletion-ledger.mjs lock"))).toBe(false);
  });

  it("refuses without the deletion ledger, before touching the database", () => {
    const { run, calls } = sandbox({ ledger: "" });
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("deletion ledger is not switched on");
    expect(calls().some((c) => c.startsWith("docker exec"))).toBe(false);
  });

  it("restore-postgres.sh refuses with the ledger on (points to restore-with-deletions)", () => {
    const on = sandbox();
    const r = on.run("restore-postgres.sh", {}, "RESTORE\n");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("restore-with-deletions.sh");
    expect(on.calls().some((c) => c.startsWith("docker exec"))).toBe(false);
  });

  it.each([
    ["no environment label", "POSTGRES_DB=amanah_x\n", {}],
    ["production database name", "AMANAH_DEPLOYMENT_ENV=staging\nPOSTGRES_DB=amanah\n", {}],
    ["production container", "AMANAH_DEPLOYMENT_ENV=staging\nPOSTGRES_DB=amanah_staging\n", { POSTGRES_CONTAINER: "amanah-postgres" }],
    ["old override variable", "POSTGRES_DB=amanah\n", { RESTORE_WITHOUT_DELETION_LEDGER: "I_UNDERSTAND_DELETIONS_RETURN" }],
    ["override variable in the env file", "RESTORE_WITHOUT_DELETION_LEDGER=I_UNDERSTAND_DELETIONS_RETURN\nPOSTGRES_DB=amanah\n", {}],
  ])("restore-postgres.sh refuses production without ledger, no override (Fable H3): %s", (_l, envText, extra) => {
    const box = sandbox({ envText: envText as string });
    const r = box.run("restore-postgres.sh", extra as Record<string, string>, "RESTORE\n");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("would bring deleted accounts and data back");
    expect(box.calls().some((c) => c.startsWith("docker exec"))).toBe(false);
  });

  it("restore-postgres.sh still restores an explicit staging environment with its own container and database", () => {
    const box = sandbox({ envText: "AMANAH_DEPLOYMENT_ENV=staging\nPOSTGRES_DB=amanah_staging\n", psName: "amanah-staging-postgres" });
    const r = box.run("restore-postgres.sh", { POSTGRES_CONTAINER: "amanah-staging-postgres" }, "RESTORE\n");
    expect(r.status, r.stderr).toBe(0);
    expect(box.calls().some((c) => c.startsWith("docker exec -i amanah-staging-postgres psql"))).toBe(true);
  });

  it("the ledger entry of an automatically removed unconfirmed registration (T-1) deletes it again after a restore", async () => {
    const base = scratch("t3-ledger-");
    const config = readLedgerConfig({
      AMANAH_DELETION_LEDGER: "required",
      AMANAH_DELETION_LEDGER_DIR: join(base, "ledger"),
      AMANAH_DELETION_LEDGER_HEAD: join(base, "other", "head.json"),
      AMANAH_DELETION_LEDGER_KEYS: `a:${Buffer.alloc(32, 1).toString("base64")}`,
      AMANAH_BACKUP_MAX_RETENTION_DAYS: "30",
    } as unknown as NodeJS.ProcessEnv);
    expect(config.retentionDays).toBe(37); // 30 days of backups + 7 days margin
    initLedger(config);
    recordDeletion(config, { kind: "account_deleted", userId: "user-unconfirmed" });
    const executed: Array<[string, unknown[]]> = [];
    const db = {
      rows: async () => [{ id: "user-unconfirmed" }, { id: "user-other" }],
      exec: async (sql: string, params: unknown[]) => {
        executed.push([sql, params]);
        return 1;
      },
    };
    const result = await replayDeletions(db, config, verifyLedger(config));
    expect(result.accounts).toBe(1);
    expect(executed).toHaveLength(1);
    expect(executed[0][0]).toMatch(/^DELETE FROM users WHERE id = \$1/);
    expect(executed[0][1][0]).toBe("user-unconfirmed");
    expect(readFileSync(join(base, "ledger", "deletions.jsonl"), "utf8")).toContain(pseudonymFor(config, "user-unconfirmed"));
  });
});

describe("T-3 retention is monitored (Fable H2): deploy/production/check-retention.sh", () => {
  const CHECK = join(REPO, "deploy/production/check-retention.sh");
  function base(files: string[], state?: string) {
    const b = scratch("t3-base-");
    mkdirSync(join(b, "backups"));
    for (const f of files) writeFileSync(join(b, "backups", f), AGE_BODY);
    if (state !== undefined) writeFileSync(join(b, "state-retention.last"), state);
    return spawnSync("bash", [CHECK], { env: { PATH: process.env.PATH ?? "", TZ: "UTC", BASE: b, RETENTION_NOW: String(NOW) } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  }

  it("OK when the last run completed and no backup is 30 days old", () => {
    const r = base([fresh, nameFor(29 * D)], "date=2026-12-01T03:15:05+00:00\nexit=0\n");
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).not.toContain("FAIL");
  });

  it("FAIL when the retention stopped for lack of a restore proof", () => {
    const r = base([fresh], "date=2026-12-01T03:15:05+00:00\nexit=3\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL  Aufbewahrung gestoppt");
  });

  it("FAIL when any own backup is 30 days or older, even if the last run claims success", () => {
    const r = base([fresh, nameFor(30 * D), "altbestand-klartext-20261103.tar.gz.age"], "date=x\nexit=0\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(`FAIL  1 Sicherung(en) 30 Tage oder aelter (aelteste: ${nameFor(30 * D)})`);
  });

  it("FAIL when the backup folder is missing (Fable NP-N1)", () => {
    const b = scratch("t3-base-");
    const r = spawnSync("bash", [CHECK], { env: { PATH: process.env.PATH ?? "", BASE: b } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL  Backup-Ordner fehlt");
  });

  it("FAIL for own files with an invalid time stamp (they would never be deleted)", () => {
    const r = base([fresh, "amanah_amanah_20261399_031500.sql.gz.age"], "date=x\nexit=0\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("ungueltigem Zeitstempel");
  });

  it("prod-check.sh raises the alarm for deletion-ledger ALARM lines of the app", () => {
    const prod = readFileSync(join(REPO, "deploy/production/prod-check.sh"), "utf8");
    expect(prod).toContain("\\[deletion-ledger\\] ALARM");
  });

  it("is called by the cron check prod-check.sh and by check-backup-cron.sh", () => {
    const prod = readFileSync(join(REPO, "deploy/production/prod-check.sh"), "utf8");
    expect(prod).toContain('"$BASE/check-retention.sh"');
    expect(prod).toMatch(/check-retention\.sh" 2>&1\)" \|\| rc=1/);
    expect(readFileSync(join(REPO, "deploy/production/check-backup-cron.sh"), "utf8")).toContain("check-retention.sh");
  });
});

describe("T-3 owner pull fetches only regular dumps, not the old archive (Fable M5)", () => {
  it("rsync includes only the strict dump name", () => {
    const pull = readFileSync(join(REPO, "scripts/owner-backup-pull.sh"), "utf8");
    expect(pull).toContain("--include='amanah_amanah_[0-9]*_[0-9]*.sql.gz.age' --exclude='*'");
    expect(pull).not.toContain("--include='*.age'");
  });
});

describe("Fable NP2-M3/M4: ledger copy monitored, owner's daily job as external sign of life", () => {
  it("check-retention reports a failed ledger copy", () => {
    const b = scratch("t3-base-");
    mkdirSync(join(b, "backups"));
    writeFileSync(join(b, "backups", fresh), AGE_BODY);
    writeFileSync(join(b, "state-retention.last"), "date=x\nexit=0\n");
    writeFileSync(join(b, "state-ledger-copy.last"), "date=2026-12-02T03:15:05+01:00\nresult=failed\n");
    const r = spawnSync("bash", [join(REPO, "deploy/production/check-retention.sh")], {
      env: { PATH: process.env.PATH ?? "", TZ: "UTC", BASE: b, RETENTION_NOW: String(NOW) } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("Kopie des Loeschprotokolls fehlgeschlagen");
  });

  it("owner-backup-daily.sh alarms when the newest backup is older than 26 h (server or cron stopped), and passes when fresh", () => {
    const dir = scratch("t3-daily-");
    const bin = join(dir, "scripts");
    mkdirSync(bin);
    cpSync(join(REPO, "scripts/owner-backup-daily.sh"), join(bin, "owner-backup-daily.sh"));
    writeFileSync(join(bin, "owner-backup-pull.sh"), "#!/usr/bin/env bash\nexit 0\n"); // stand-in: pull already done
    chmodSync(join(bin, "owner-backup-pull.sh"), 0o755);
    const target = join(dir, "copies");
    mkdirSync(target);
    const f = join(target, "amanah_amanah_20261201_031501.sql.gz.age");
    writeFileSync(f, AGE_BODY);
    const old = Date.now() / 1000 - 30 * 3600;
    utimesSync(f, old, old);
    const run = () => spawnSync("bash", [join(bin, "owner-backup-daily.sh")], {
      env: { PATH: process.env.PATH ?? "", HOME: dir, WASIYYA_BACKUP_DIR: target } as unknown as NodeJS.ProcessEnv,
      encoding: "utf8",
    });
    const stale = run();
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain("kein Backup juenger als 26 h");
    utimesSync(f, Date.now() / 1000, Date.now() / 1000);
    expect(run().status).toBe(0);
  });

  it("the backup job copies the ledger consistently and verifies it before encrypting; pull errors are reported", () => {
    const enc = readFileSync(join(REPO, "deploy/production/backup-encrypted.sh"), "utf8");
    expect(enc).toContain("node scripts/deletion-ledger.mjs verify");
    expect(enc).toContain("state-ledger-copy.last");
    const pull = readFileSync(join(REPO, "scripts/owner-backup-pull.sh"), "utf8");
    expect(pull).not.toMatch(/amanah_ledger_latest[^\n]*\|\| true/);
    expect(pull).toContain("cp -f \"$TARGET/amanah_ledger_latest.tar.gz.age\" \"$MIRROR/\"");
  });
});
