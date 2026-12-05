import { copyFileSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  anchorMacOf,
  anchorOf,
  backupTimeFromAnchor,
  checkAnchor,
  checkClock,
  checkFreshness,
  confirmFreshness,
  purgeDamagedCopies,
  RESET_REQUIRED_HASH,
  replayDeletions,
  openLedger,
  readLedgerConfig,
  recordDeletion,
  verifyLedger,
  type LedgerConfig,
} from "@/lib/server/deletion-ledger";

// Owner order 01.12.2026: authenticity, completeness and freshness of the deletion ledger are checked
// separately; an older but formally valid ledger is refused (rollback protection); fail closed; readiness gate.

const KEY = Buffer.alloc(32, 1).toString("base64");
const OTHER_KEY = Buffer.alloc(32, 9).toString("base64");
let base: string;
const env = (over: Record<string, string> = {}) =>
  ({
    AMANAH_DELETION_LEDGER: "required",
    AMANAH_DELETION_LEDGER_DIR: join(base, "ledger"),
    AMANAH_DELETION_LEDGER_HEAD: join(base, "head", "head.json"),
    AMANAH_DELETION_LEDGER_WATERMARK: join(base, "mark", "watermark.json"),
    AMANAH_DELETION_LEDGER_KEYS: `a:${KEY}`,
    AMANAH_BACKUP_MAX_RETENTION_DAYS: "30",
    ...over,
  }) as unknown as NodeJS.ProcessEnv;
const cfg = (over: Record<string, string> = {}): LedgerConfig => readLedgerConfig(env(over));
const ledgerFile = () => join(base, "ledger", "deletions.jsonl");
const headFile = () => join(base, "head", "head.json");
const markFile = () => join(base, "mark", "watermark.json");
const snapshot = (name: string) => {
  for (const [f, n] of [[ledgerFile(), "l"], [headFile(), "h"], [markFile(), "m"]] as const) copyFileSync(f, join(base, `${name}.${n}`));
};
const restore = (name: string, parts: Array<"l" | "h" | "m">) => {
  for (const p of parts) copyFileSync(join(base, `${name}.${p}`), { l: ledgerFile(), h: headFile(), m: markFile() }[p]);
};
const code = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ledger-int-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function threeDeletions(c: LedgerConfig) {
  openLedger(c);
  recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
  recordDeletion(c, { kind: "folder_deleted", userId: "user-2" });
  recordDeletion(c, { kind: "account_deleted", userId: "user-3" });
}

describe("configuration", () => {
  it("the watermark must live apart from ledger and head", () => {
    expect(code(() => cfg({ AMANAH_DELETION_LEDGER_WATERMARK: join(base, "ledger", "w.json") }))).toBe("config_invalid");
    expect(code(() => cfg({ AMANAH_DELETION_LEDGER_WATERMARK: join(base, "head", "w.json") }))).toBe("config_invalid");
  });
});

describe("1. checksum and authenticity (HMAC with a key outside database and ledger store)", () => {
  it("a changed entry, a re-computed hash without the key, or another key are refused", () => {
    const c = cfg();
    threeDeletions(c);
    const lines = readFileSync(ledgerFile(), "utf8").trim().split("\n");
    const edited = JSON.parse(lines[2]);
    edited.at = "2020-01-01T00:00:00.000Z"; // move a deletion before any backup
    writeFileSync(ledgerFile(), [...lines.slice(0, 2), JSON.stringify(edited), lines[3]].join("\n") + "\n");
    expect(code(() => verifyLedger(c))).toBe("ledger_tampered");
    expect(code(() => verifyLedger(cfg({ AMANAH_DELETION_LEDGER_KEYS: `a:${OTHER_KEY}` })))).toBe("ledger_tampered");
  });
});

describe("2. completeness (gap-free sequence and chain)", () => {
  it("a removed entry in the middle is refused", () => {
    const c = cfg();
    threeDeletions(c);
    const lines = readFileSync(ledgerFile(), "utf8").trim().split("\n");
    writeFileSync(ledgerFile(), [lines[0], lines[1], lines[3]].join("\n") + "\n");
    expect(code(() => verifyLedger(c))).toBe("ledger_tampered");
  });
  it("a cut-off end is refused (head)", () => {
    const c = cfg();
    threeDeletions(c);
    const lines = readFileSync(ledgerFile(), "utf8").trim().split("\n");
    writeFileSync(ledgerFile(), lines.slice(0, 3).join("\n") + "\n");
    expect(code(() => verifyLedger(c))).toBe("ledger_truncated");
  });
});

describe("3. freshness / rollback protection", () => {
  it("(a) ledger alone restored from an older copy: the head is newer", () => {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
    snapshot("old");
    recordDeletion(c, { kind: "account_deleted", userId: "user-2" });
    restore("old", ["l"]);
    expect(code(() => verifyLedger(c))).toBe("ledger_truncated");
  });

  it("(b) ledger and head restored together: the signed database anchor is newer", () => {
    const c = cfg({ AMANAH_DELETION_LEDGER_WATERMARK: "" });
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
    copyFileSync(ledgerFile(), join(base, "old.l"));
    copyFileSync(headFile(), join(base, "old.h"));
    const entries = [...verifyLedger(c), recordDeletion(c, { kind: "account_deleted", userId: "user-2" })];
    const a = anchorOf(entries);
    const dbAnchor = { ...a, mac: anchorMacOf(c, a) };
    copyFileSync(join(base, "old.l"), ledgerFile());
    copyFileSync(join(base, "old.h"), headFile());
    expect(code(() => checkAnchor(c, dbAnchor))).toBe("ok");
    expect(code(() => verifyLedger(c, dbAnchor))).toBe("ledger_truncated");
  });

  it("(c) ledger, head AND database all rolled back consistently: the independent watermark is newer", () => {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
    snapshot("old");
    const oldAnchor = anchorOf(verifyLedger(c));
    recordDeletion(c, { kind: "account_deleted", userId: "user-2" });
    restore("old", ["l", "h"]); // the watermark (third place / external copy) stays new
    const signedOld = { ...oldAnchor, mac: anchorMacOf(c, oldAnchor) };
    expect(code(() => verifyLedger(c, signedOld))).toBe("ledger_stale");
  });

  it("the watermark never moves backwards, a missing or forged watermark is refused", () => {
    const c = cfg();
    threeDeletions(c);
    const mark = readFileSync(markFile(), "utf8");
    expect(JSON.parse(mark).seq).toBe(4);
    unlinkSync(markFile());
    expect(code(() => verifyLedger(c))).toBe("watermark_missing");
    const forged = JSON.parse(mark);
    forged.seq = 2;
    writeFileSync(markFile(), JSON.stringify(forged));
    expect(code(() => verifyLedger(c))).toBe("ledger_tampered");
  });

  it("the database anchor must be signed; a lowered anchor with the old signature is refused", () => {
    const c = cfg();
    threeDeletions(c);
    const a = anchorOf(verifyLedger(c));
    expect(code(() => checkAnchor(c, { ...a, mac: null }))).toBe("anchor_unsigned");
    expect(code(() => checkAnchor(c, { ...a, seq: a.seq - 1, mac: anchorMacOf(c, a) }))).toBe("ledger_tampered");
    // the signed time cannot be moved either
    const mac = anchorMacOf(c, a, new Date("2026-12-01T10:00:00Z"));
    const [kid, , sig] = mac.split(".");
    expect(code(() => checkAnchor(c, { ...a, mac: `${kid}.${Date.parse("2026-12-01T12:00:00Z")}.${sig}` }))).toBe("ledger_tampered");
    expect(code(() => checkAnchor(c, { ...a, mac: anchorMacOf(c, a) }))).toBe("ok");
    expect(code(() => checkAnchor(c, null))).toBe("ok");
  });
});

describe("fail closed at start: missing, damaged, incomplete, stale ledger → start refused", () => {
  async function startWith(prepare: () => void) {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
    snapshot("older"); // a formally valid older state of ledger, head and watermark
    recordDeletion(c, { kind: "folder_deleted", userId: "user-2" });
    recordDeletion(c, { kind: "account_deleted", userId: "user-3" });
    prepare();
    for (const [k, v] of Object.entries(env())) vi.stubEnv(k, v as string);
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    try {
      await enforceDeletionLedger();
      return "started";
    } catch (e) {
      return (e as { code?: string }).code;
    }
  }
  it.each([
    ["missing", () => unlinkSync(ledgerFile()), "ledger_lost"],
    ["damaged", () => writeFileSync(ledgerFile(), readFileSync(ledgerFile(), "utf8").replace("folder_deleted", "account_deleted")), "ledger_tampered"],
    ["incomplete", () => writeFileSync(ledgerFile(), readFileSync(ledgerFile(), "utf8").trim().split("\n").slice(0, 2).join("\n") + "\n"), "ledger_truncated"],
    ["stale: ledger and head restored from an older valid copy", () => restore("older", ["l", "h"]), "ledger_stale"],
    ["intact", () => undefined, "started"],
  ])("%s", async (_label, prepare, expected) => {
    expect(await startWith(prepare)).toBe(expected);
  });
});

describe("NP-H2: the four cases of the follow-up review, fail closed", () => {
  const HOUR = 3600_000;
  it("1. server snapshot / restore of all volumes with an equally old database: a start after a long standstill needs the external comparison", () => {
    const c = cfg();
    const t0 = new Date("2026-12-01T03:00:00Z");
    openLedger(c, null, t0);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" }, t0);
    snapshot("snap"); // everything as it was at 03:00 (snapshot)
    recordDeletion(c, { kind: "account_deleted", userId: "user-2" }, new Date("2026-12-01T05:00:00Z"));
    copyFileSync(headFile(), join(base, "external-head.json")); // the owner's copy, pulled at 05:00
    restore("snap", ["l", "h", "m"]); // snapshot rolls back ledger, head AND watermark
    const entries = verifyLedger(c); // formally valid
    const later = new Date(Date.now() + 12 * HOUR); // restart half a day after the snapshot state
    expect(code(() => checkFreshness(c, entries, 6 * HOUR, later))).toBe("freshness_unconfirmed");
    // the external copy is newer: confirmation refused, the start stays refused
    expect(code(() => confirmFreshness(c, join(base, "external-head.json"), later))).toBe("ledger_stale");
    expect(code(() => checkFreshness(c, entries, 6 * HOUR, later))).toBe("freshness_unconfirmed");
  });

  it("1b. after a standstill the start goes ahead once an external copy that is not newer has been compared", () => {
    const c = cfg();
    const t0 = new Date("2026-12-01T03:00:00Z");
    openLedger(c, null, t0);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" }, t0);
    copyFileSync(headFile(), join(base, "external-head.json")); // owner copy pulled now
    recordDeletion(c, { kind: "account_deleted", userId: "user-2" }); // the server goes on
    const entries = verifyLedger(c);
    const later = new Date(Date.now() + 24 * HOUR);
    expect(code(() => checkFreshness(c, entries, 6 * HOUR, later))).toBe("freshness_unconfirmed");
    confirmFreshness(c, join(base, "external-head.json"), later);
    expect(code(() => checkFreshness(c, entries, 6 * HOUR, later))).toBe("ok");
  });

  it("1c. confirm-fresh refuses local files: the head or watermark itself, or a copy with identical content (NP2-H2)", () => {
    const c = cfg();
    threeDeletions(c);
    expect(code(() => confirmFreshness(c, headFile()))).toBe("external_copy_local");
    expect(code(() => confirmFreshness(c, markFile()))).toBe("external_copy_local");
    copyFileSync(headFile(), join(base, "copy-of-local-head.json"));
    expect(code(() => confirmFreshness(c, join(base, "copy-of-local-head.json")))).toBe("external_copy_local");
    // only right after a total loss, volumes filled from exactly this copy (09 §12.5)
    expect(code(() => confirmFreshness(c, join(base, "copy-of-local-head.json"), new Date(), true))).toBe("ok");
  });

  it("1d. the window without heartbeat is short: 45 minutes by default, never more than 6 hours", async () => {
    const { maxGapMs } = await import("@/lib/server/deletion-gate");
    expect(maxGapMs({} as NodeJS.ProcessEnv)).toBe(45 * 60_000);
    expect(maxGapMs({ AMANAH_DELETION_LEDGER_MAX_GAP_MINUTES: "10000" } as unknown as NodeJS.ProcessEnv)).toBe(6 * HOUR);
  });

  it("1e. a clock set back behind the last heartbeat or anchor is refused (NP2-H2)", () => {
    const c = cfg();
    threeDeletions(c);
    expect(code(() => checkClock(c, null, new Date(Date.now() - 3 * HOUR)))).toBe("clock_moved_back");
    expect(code(() => checkClock(c, null, new Date()))).toBe("ok");
    const a = anchorOf(verifyLedger(c));
    const future = { ...a, mac: anchorMacOf(c, a, new Date(Date.now() + 2 * HOUR)) };
    expect(code(() => checkClock(c, future, new Date()))).toBe("clock_moved_back");
  });

  it("2. ledger and head deleted (database without anchor): the start never silently creates a new ledger", async () => {
    const c = cfg({ AMANAH_DELETION_LEDGER_WATERMARK: "" });
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-1" });
    unlinkSync(ledgerFile());
    unlinkSync(headFile());
    for (const [k, v] of Object.entries(env({ AMANAH_DELETION_LEDGER_WATERMARK: "" }))) vi.stubEnv(k, v as string);
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    await expect(enforceDeletionLedger()).rejects.toThrow("ledger_missing");
  });

  it("3. a backup older than the ledger covers: checked with the signed anchor time (Postgres path, see integration test)", () => {
    const src = readFileSync("src/lib/server/deletion-gate.ts", "utf8");
    expect(src).toContain('throw new LedgerError("backup_not_covered")');
    expect(src).toContain('throw new LedgerError("anchor_missing")');
  });

  it("4. replay with a wrong backup time: the signed anchor decides, a time that does not fit is refused", () => {
    const c = cfg();
    threeDeletions(c);
    const a = anchorOf(verifyLedger(c));
    const at = new Date("2026-12-01T03:14:00Z");
    const anchor = { ...a, mac: anchorMacOf(c, a, at) };
    expect(backupTimeFromAnchor(anchor).toISOString()).toBe(at.toISOString());
    expect(code(() => backupTimeFromAnchor(anchor, new Date("2026-12-01T03:15:02Z")))).toBe("ok");
    // a later given time (renamed file, long-stopped app) is harmless: the earlier anchor time is used (NP2-N4)
    expect(backupTimeFromAnchor(anchor, new Date("2026-12-05T03:15:00Z")).toISOString()).toBe(at.toISOString());
    // a backup cannot be older than its own anchor
    expect(code(() => backupTimeFromAnchor(anchor, new Date("2026-11-01T03:15:00Z")))).toBe("backup_time_mismatch");
    expect(code(() => backupTimeFromAnchor(null))).toBe("anchor_missing");
  });

  it("damaged copies from repairs are removed after the ledger retention", () => {
    const c = cfg();
    threeDeletions(c);
    const old = Date.now() - 40 * 86400_000;
    writeFileSync(join(base, "ledger", `deletions.jsonl.damaged-${old}`), "x");
    writeFileSync(join(base, "ledger", `deletions.jsonl.damaged-${Date.now()}`), "x");
    expect(purgeDamagedCopies(c)).toBe(1);
  });
});

describe("NP2-H1 / NP2-H3", () => {
  it("recording never creates a ledger: missing files at runtime fail, the wrapper closes the gate with ALARM", async () => {
    const c = cfg();
    expect(code(() => recordDeletion(c, { kind: "account_deleted", userId: "u" }))).toBe("ledger_missing");
    const { withDeletionLedger } = await import("@/lib/server/deletion-gate");
    const { isLedgerGateOpen, openLedgerGate } = await import("@/lib/server/ledger-readiness");
    vi.stubEnv("AMANAH_DELETION_LEDGER", "required");
    openLedgerGate();
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((m: string) => void errors.push(m));
    const deleteUser = vi.fn(async () => undefined);
    const repo = withDeletionLedger({ deleteUser } as never, c);
    await expect(repo.deleteUser("u")).rejects.toThrow("ledger_missing");
    expect(deleteUser).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 10));
    expect(isLedgerGateOpen()).toBe(false);
    expect(errors.join("\n")).toContain("[deletion-ledger] ALARM recording failed (ledger_missing)");
  });

  it("an anchor row copied from a newer database is refused: its generation was never reached here", () => {
    const c = cfg();
    threeDeletions(c);
    const a = anchorOf(verifyLedger(c));
    const fromNewerDb = { ...a, mac: anchorMacOf(c, a, new Date(), "a", 500) };
    expect(code(() => checkAnchor(c, fromNewerDb, 500))).toBe("ok");
    expect(code(() => checkAnchor(c, fromNewerDb, 300))).toBe("anchor_transplanted");
  });
});

describe("NP-M3: password changes and sessions after a restore", () => {
  function fakeDb(users: string[]) {
    const calls: Array<[string, unknown[]]> = [];
    return {
      calls,
      db: {
        rows: async () => users.map((id) => ({ id })),
        exec: async (sql: string, params: unknown[]) => {
          calls.push([sql, params]);
          return 1;
        },
      },
    };
  }

  it("a password change newer than the restored database makes the old password unusable and ends its sessions", async () => {
    const c = cfg();
    openLedger(c, null, new Date("2026-12-01T01:00:00Z"));
    recordDeletion(c, { kind: "credentials_changed", userId: "user-1" }, new Date("2026-12-01T05:00:00Z"));
    const entries = verifyLedger(c);
    const restored = { ...anchorOf(entries), seq: 1, mac: "" };
    restored.mac = anchorMacOf(c, restored, new Date("2026-12-01T03:00:00Z")); // backup from 03:00
    const { db, calls } = fakeDb(["user-1"]);
    const r = await replayDeletions(db, c, entries, restored);
    expect(r.credentials).toBe(1);
    expect(calls.find(([sql]) => sql.startsWith("UPDATE users SET password_hash"))?.[1]).toEqual(["user-1", RESET_REQUIRED_HASH]);
    expect(calls.some(([sql]) => sql === "DELETE FROM sessions WHERE user_id = $1")).toBe(true);
  });

  it("NP2-M1: a late or failed anchor step (database NOT behind) never replaces a fresh password", async () => {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "credentials_changed", userId: "user-1" }); // password changed just now
    const entries = verifyLedger(c);
    // the anchor step after the change failed: the anchor is from a few minutes before the change
    const stale = { ...anchorOf(entries), seq: 1, mac: "" };
    stale.mac = anchorMacOf(c, stale, new Date(Date.now() - 5 * 60_000));
    const { db, calls } = fakeDb(["user-1"]);
    const r = await replayDeletions(db, c, entries, stale);
    expect(r.credentials).toBe(0);
    expect(calls.some(([sql]) => sql.startsWith("UPDATE users SET password_hash"))).toBe(false);
  });

  it("normal operation (anchor newer than the change): nothing is touched", async () => {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "credentials_changed", userId: "user-1" });
    const entries = verifyLedger(c);
    const current = { ...anchorOf(entries), mac: anchorMacOf(c, anchorOf(entries), new Date(Date.now() + 1000)) };
    const { db, calls } = fakeDb(["user-1"]);
    const r = await replayDeletions(db, c, entries, current);
    expect(r.credentials).toBe(0);
    expect(r.sessions).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("a database behind the ledger heartbeat (restore): every session and unused link is removed", async () => {
    const c = cfg();
    threeDeletions(c);
    const entries = verifyLedger(c);
    const old = { ...anchorOf(entries), mac: anchorMacOf(c, anchorOf(entries), new Date(Date.now() - 24 * 3600_000)) };
    const { db, calls } = fakeDb([]);
    const r = await replayDeletions(db, c, entries, old);
    expect(r.sessions).toBe(2);
    expect(calls.map(([sql]) => sql)).toEqual(["DELETE FROM sessions", "DELETE FROM auth_tokens WHERE used_at IS NULL"]);
  });

  it("the ledger-wrapped repository records password changes", () => {
    const src = readFileSync("src/lib/server/deletion-gate.ts", "utf8");
    expect(src).toContain('wrapped.updatePassword = (userId, newPassword) => guarded([{ kind: "credentials_changed", userId }]');
  });
});

describe("periodic reconciliation and readiness gate", () => {
  it("a failing reconciliation closes the gate, raises ALARM and ends the process", async () => {
    const c = cfg();
    threeDeletions(c);
    for (const [k, v] of Object.entries(env())) vi.stubEnv(k, v as string);
    unlinkSync(ledgerFile());
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((m: string) => void errors.push(m));
    const { reconcileDeletionLedger } = await import("@/lib/server/deletion-gate");
    const { isLedgerGateOpen, openLedgerGate } = await import("@/lib/server/ledger-readiness");
    openLedgerGate();
    const exit = vi.fn() as unknown as (code: number) => never;
    await reconcileDeletionLedger(exit);
    expect(exit).toHaveBeenCalledWith(1);
    expect(isLedgerGateOpen()).toBe(false);
    expect(errors.join("\n")).toContain("[deletion-ledger] ALARM reconciliation failed (ledger_lost)");
  });

  it("the proxy answers 503 for every path until the start-up reconciliation has finished", async () => {
    vi.stubEnv("AMANAH_DELETION_LEDGER", "required");
    const { closeLedgerGate, openLedgerGate } = await import("@/lib/server/ledger-readiness");
    const { proxy } = await import("@/proxy");
    closeLedgerGate();
    for (const path of ["/", "/api/health", "/api/amanah", "/dashboard", "/login"]) {
      expect((await proxy(new NextRequest(`http://localhost${path}`))).status, path).toBe(503);
    }
    openLedgerGate();
    expect((await proxy(new NextRequest("http://localhost/api/health"))).status).not.toBe(503);
  });

  it("without the ledger there is no gate", async () => {
    vi.stubEnv("AMANAH_DELETION_LEDGER", "");
    const { closeLedgerGate } = await import("@/lib/server/ledger-readiness");
    const { proxy } = await import("@/proxy");
    closeLedgerGate();
    expect((await proxy(new NextRequest("http://localhost/"))).status).not.toBe(503);
  });

  it("instrumentation opens the gate only after the reconciliation and starts jobs after it", () => {
    const src = readFileSync("src/instrumentation.ts", "utf8");
    const close = src.indexOf("closeLedgerGate();");
    const enforce = src.indexOf("await enforceDeletionLedger();");
    const open = src.indexOf("openLedgerGate();");
    const jobs = src.indexOf("startHistoryPurge();");
    expect(close).toBeGreaterThan(0);
    expect(close).toBeLessThan(enforce);
    expect(enforce).toBeLessThan(open);
    expect(open).toBeLessThan(jobs);
  });
});

describe("data minimisation", () => {
  it("the ledger holds keyed pseudonyms, times and kinds only — no ids, no e-mail addresses", () => {
    const c = cfg();
    openLedger(c);
    recordDeletion(c, { kind: "account_deleted", userId: "user-with-mail@test.invalid" });
    const raw = readFileSync(ledgerFile(), "utf8") + readFileSync(headFile(), "utf8") + readFileSync(markFile(), "utf8");
    expect(raw).not.toContain("user-with-mail");
    expect(raw).not.toContain("@");
    const entry = JSON.parse(raw.split("\n")[1]);
    expect(Object.keys(entry).sort()).toEqual(["at", "epoch", "kid", "mac", "prev", "seq", "subject", "type"]);
  });
});
