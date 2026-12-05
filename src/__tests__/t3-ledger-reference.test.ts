import { createServer, type AddressInfo } from "node:net";
import { spawn, type ChildProcess } from "child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initLedger, openLedger, readLedgerConfig, recordDeletion, verifyLedger, type LedgerConfig } from "@/lib/server/deletion-ledger";
import {
  compareWithReference,
  referenceFromEnv,
  signReference,
  verifyReference,
  type ReferenceReadResult,
} from "@/lib/server/ledger-reference";

// Owner order 01.12.2026: rollback protection through an independent EXTERNAL reference — counters and hash chain,
// not time; unreachable or invalid → fail closed. HTTP service tested as a separate local process
// (scripts/ledger-reference-server.mjs); the container run is part of the production-near probe.

const KEY = Buffer.alloc(32, 1).toString("base64");
let base: string;
const env = (over: Record<string, string> = {}) =>
  ({
    AMANAH_DELETION_LEDGER: "required",
    AMANAH_DELETION_LEDGER_DIR: join(base, "ledger"),
    AMANAH_DELETION_LEDGER_HEAD: join(base, "head", "head.json"),
    AMANAH_DELETION_LEDGER_WATERMARK: join(base, "mark", "watermark.json"),
    AMANAH_DELETION_LEDGER_KEYS: `a:${KEY}`,
    AMANAH_BACKUP_MAX_RETENTION_DAYS: "30",
    AMANAH_DELETION_LEDGER_REFERENCE: "file",
    AMANAH_DELETION_LEDGER_REFERENCE_FILE: join(base, "external", "reference.json"),
    AMANAH_DELETION_LEDGER_REFERENCE_FILE_ALLOWED: "yes",
    AMANAH_DELETION_LEDGER_REFERENCE_INSTANCE: "test",
    ...over,
  }) as unknown as NodeJS.ProcessEnv;
const cfg = (): LedgerConfig => readLedgerConfig(env());
const files = () => ({
  l: join(base, "ledger", "deletions.jsonl"),
  h: join(base, "head", "head.json"),
  m: join(base, "mark", "watermark.json"),
});

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ledger-ref-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

function stub(over: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(env(over))) vi.stubEnv(k, v as string);
}

/** What `deletion-ledger.mjs init` does: genesis plus the first external reference. */
async function init(c: LedgerConfig) {
  initLedger(c);
  const { pushLedgerState } = await import("@/lib/server/deletion-gate");
  await pushLedgerState(referenceFromEnv(), c, verifyLedger(c), 0);
}

async function enforce() {
  const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
  try {
    await enforceDeletionLedger();
    return "started";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}

describe("signature and comparison (counters and hash chain, not time)", () => {
  const keys = new Map([["a", Buffer.alloc(32, 1)]]);
  const entries = [
    { epoch: 1, seq: 1, mac: "m1", prev: "" },
    { epoch: 1, seq: 2, mac: "m2", prev: "m1" },
    { epoch: 1, seq: 3, mac: "m3", prev: "m2" },
  ];
  const read = (s: Partial<{ epoch: number; seq: number; lastMac: string; generation: number; instance: string }>, serverTime = Date.now()): ReferenceReadResult => ({
    state: { ...signReference(keys, "a", { instance: "test", epoch: 1, seq: 3, lastMac: "m3", generation: 10, ...s }), counter: 1 },
    serverTime,
  });

  it("valid, equal state: ok; database generation behind the reference → restored", () => {
    expect(compareWithReference(keys, "test", entries, 10, read({}))).toMatchObject({ ok: true, databaseRestored: false });
    expect(compareWithReference(keys, "test", entries, 7, read({}))).toMatchObject({ ok: true, databaseRestored: true });
  });
  it("ledger behind the reference (rolled back with all local files and the database) → ledger_stale", () => {
    expect(compareWithReference(keys, "test", entries.slice(0, 2), 10, read({}))).toEqual({ ok: false, code: "ledger_stale" });
  });
  it("same position, other chain (forged or replaced ledger) → ledger_tampered", () => {
    expect(compareWithReference(keys, "test", entries, 10, read({ lastMac: "other" }))).toEqual({ ok: false, code: "ledger_tampered" });
  });
  it("missing, foreign or forged reference → fail closed", () => {
    expect(compareWithReference(keys, "test", entries, 10, { state: null, serverTime: Date.now() })).toEqual({ ok: false, code: "reference_missing" });
    expect(compareWithReference(keys, "test", entries, 10, read({ instance: "other" }))).toEqual({ ok: false, code: "reference_invalid" });
    const forged = read({});
    forged.state!.seq = 2;
    expect(verifyReference(keys, forged.state!)).toBe(false);
    expect(compareWithReference(keys, "test", entries, 10, forged)).toEqual({ ok: false, code: "reference_invalid" });
  });
  it("clock set back (or forward) against the reference's clock → clock_mismatch", () => {
    expect(compareWithReference(keys, "test", entries, 10, read({}, Date.now() + 3600_000))).toEqual({ ok: false, code: "clock_mismatch" });
    expect(compareWithReference(keys, "test", entries, 10, read({}, Date.now() - 3600_000))).toEqual({ ok: false, code: "clock_mismatch" });
  });
  it("after a purge (renumbered entries) the chain still links to the reference", () => {
    const purged = [{ epoch: 1, seq: 4, mac: "c4", prev: "m3" }, { epoch: 1, seq: 5, mac: "m5", prev: "c4" }];
    expect(compareWithReference(keys, "test", purged, 10, read({}))).toMatchObject({ ok: true, databaseRestored: false });
  });
});

describe("enforced at start and while recording (memory storage, file reference)", () => {
  it("a snapshot that sets ledger, head and watermark back together is refused — whatever the clock says", async () => {
    stub();
    const c = cfg();
    await init(c);
    recordDeletion(c, { kind: "account_deleted", userId: "u1" });
    expect(await enforce()).toBe("started"); // reference now at seq 2
    const f = files();
    for (const [k, p] of Object.entries(f)) copyFileSync(p, join(base, `snap.${k}`));
    recordDeletion(c, { kind: "account_deleted", userId: "u2" });
    expect(await enforce()).toBe("started"); // reference at seq 3
    for (const [k, p] of Object.entries(f)) copyFileSync(join(base, `snap.${k}`), p); // snapshot restored
    expect(verifyLedger(c)).toHaveLength(2); // formally valid on its own
    expect(await enforce()).toBe("ledger_stale");
  });

  it("an empty reference (never initialised, or wiped at the service) → start refused", async () => {
    stub();
    const c = cfg();
    initLedger(c);
    expect(await enforce()).toBe("reference_missing");
  });

  it("reference not configured in production → start refused", async () => {
    stub({ AMANAH_DELETION_LEDGER_REFERENCE: "" });
    vi.stubEnv("NODE_ENV", "production");
    const c = cfg();
    initLedger(c);
    expect(await enforce()).toBe("reference_missing");
  });

  it("reference unreachable → start refused", async () => {
    stub({
      AMANAH_DELETION_LEDGER_REFERENCE: "http",
      AMANAH_DELETION_LEDGER_REFERENCE_URL: "http://127.0.0.1:9", // nothing listens
      AMANAH_DELETION_LEDGER_REFERENCE_TOKEN: "x".repeat(32),
    });
    const c = cfg();
    initLedger(c);
    expect(await enforce()).toBe("reference_unreachable");
  });

  it("reference unreachable while recording → the deletion is refused and cancelled, nothing deleted", async () => {
    stub({
      AMANAH_DELETION_LEDGER_REFERENCE: "http",
      AMANAH_DELETION_LEDGER_REFERENCE_URL: "http://127.0.0.1:9",
      AMANAH_DELETION_LEDGER_REFERENCE_TOKEN: "x".repeat(32),
    });
    const c = cfg();
    initLedger(c);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { withDeletionLedger } = await import("@/lib/server/deletion-gate");
    const deleteUser = vi.fn(async () => undefined);
    const repo = withDeletionLedger({ deleteUser } as never, c);
    await expect(repo.deleteUser("u")).rejects.toThrow("reference_unreachable");
    expect(deleteUser).not.toHaveBeenCalled();
    expect(verifyLedger(c).map((e) => e.type)).toEqual(["genesis", "account_deleted", "cancelled"]);
  });

  it("a file reference is refused unless explicitly allowed (development and tests only)", () => {
    expect(() => referenceFromEnv(env({ AMANAH_DELETION_LEDGER_REFERENCE_FILE_ALLOWED: "" }))).toThrow("reference_not_configured");
    expect(() =>
      referenceFromEnv(env({ NODE_ENV: "production", AMANAH_DELETION_LEDGER_REFERENCE: "http", AMANAH_DELETION_LEDGER_REFERENCE_URL: "http://ref.example.org", AMANAH_DELETION_LEDGER_REFERENCE_TOKEN: "x".repeat(32) })),
    ).toThrow("reference_not_configured"); // token never over plain http across networks
  });
});

describe("HTTP reference service (scripts/ledger-reference-server.mjs as a separate process)", () => {
  let server: ChildProcess;
  let port = 0;
  const TOKEN = "t".repeat(32);
  let data: string;
  beforeAll(async () => {
    data = mkdtempSync(join(tmpdir(), "ref-srv-"));
    // A port the system just handed out; a random number could hit a listener of another program.
    port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, "127.0.0.1", () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => resolve(free));
      });
    });
    server = spawn("node", ["scripts/ledger-reference-server.mjs", String(port)], {
      env: { ...process.env, REFERENCE_TOKEN: TOKEN, REFERENCE_DATA: data },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolve, reject) => {
      server.stdout!.on("data", (d) => String(d).includes("reference service") && resolve());
      let stderr = "";
      server.stderr!.on("data", (d) => (stderr += String(d)));
      server.once("exit", (code) => reject(new Error(`reference server exited (${code}): ${stderr.slice(-500)}`)));
    });
  });
  afterAll(() => {
    server?.kill();
    rmSync(data, { recursive: true, force: true });
  });

  it("stores forward only (409 behind), refuses a wrong token, and the full start/rollback cycle works over HTTP", async () => {
    const over = {
      AMANAH_DELETION_LEDGER_REFERENCE: "http",
      AMANAH_DELETION_LEDGER_REFERENCE_URL: `http://127.0.0.1:${port}`,
      AMANAH_DELETION_LEDGER_REFERENCE_TOKEN: TOKEN,
    };
    const bad = await fetch(`http://127.0.0.1:${port}/ref/test`, { headers: { authorization: "Bearer wrong" } });
    expect(bad.status).toBe(401);
    stub(over);
    const c = cfg();
    await init(c);
    expect(await enforce()).toBe("started");
    const f = files();
    for (const [k, p] of Object.entries(f)) copyFileSync(p, join(base, `snap.${k}`));
    recordDeletion(c, { kind: "account_deleted", userId: "u1" });
    expect(await enforce()).toBe("started");
    const stored = JSON.parse(readFileSync(join(data, "test.json"), "utf8"));
    expect(stored.seq).toBe(2);
    expect(stored.counter).toBeGreaterThanOrEqual(2);
    // a rolled-back state cannot be written back to the service
    const { state } = { state: { ...stored, seq: 1, counter: undefined } };
    const put = await fetch(`http://127.0.0.1:${port}/ref/test`, { method: "PUT", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(state) });
    expect(put.status).toBe(409);
    for (const [k, p] of Object.entries(f)) copyFileSync(join(base, `snap.${k}`), p);
    expect(await enforce()).toBe("ledger_stale");
    // no personal data at the service: positions, MAC and counters only
    const raw = readFileSync(join(data, "test.json"), "utf8");
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["counter", "epoch", "generation", "instance", "kid", "lastMac", "mac", "seq"]);
  });
});

void openLedger;
void writeFileSync;
