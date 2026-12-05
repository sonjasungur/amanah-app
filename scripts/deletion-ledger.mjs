#!/usr/bin/env node
/**
 * Operator tool for the deletion ledger (src/lib/server/deletion-ledger.ts). Prints codes and
 * counts only, never pseudonyms or keys. Commands:
 *   status                         checks the ledger against head and database anchor
 *   verify                         the same without a database, e.g. before a restore
 *   lock | unlock                  restore lock; the application refuses to start while it is set
 *   replay --backup-taken-at=ISO   checks coverage and applies the deletions in one transaction
 *   purge                          removes entries past the retention
 *   repair-tail                    removes half a last line after a crash; needs AMANAH_LEDGER_REPAIR=yes
 *   rebuild-head                   new head for an intact ledger, checked by the anchor; needs AMANAH_LEDGER_REPAIR=yes
 *   accept-loss                    new epoch after a real loss; needs AMANAH_LEDGER_ACCEPT_LOSS=yes
 *   init                           creates the ledger once (genesis) and the signed database anchor; refuses if any
 *                                  ledger, head or watermark exists; needs AMANAH_LEDGER_INIT=yes
 *   confirm-fresh --external=PATH  compares the ledger with an external copy of its head (owner copy, never the local
 *                                  head/watermark) and confirms it for a start after a standstill; refuses if the
 *                                  external copy is newer. --same-as-restored-copy only after a total loss when the
 *                                  volumes were filled from exactly that copy (09 §12.5)
 *   sign-anchor --external=PATH    signs an existing unsigned database anchor once, only with an external head copy
 *                                  that is not newer than the ledger; signs with the time of that copy, so the
 *                                  database counts as restored (sessions end); needs AMANAH_LEDGER_REPAIR=yes
 * replay takes the backup time from the signed anchor in the restored database; --backup-taken-at is only
 * cross-checked (wrong time → refused).
 * Exit 0 = fine. Requires Node >= 22.18 / 24 (native TypeScript type stripping).
 */
import pg from "pg";

const {
  acceptLedgerLoss,
  anchorOf,
  ANCHOR_SQL,
  CURRENT_GENERATION_SQL,
  GENERATION_SQL,
  anchorMacOf,
  anchorTime,
  backupTimeFromAnchor,
  checkAnchor,
  confirmFreshness,
  headOf,
  initLedger,
  touchMarks,
  assertBackupCovered,
  isRestorePending,
  ledgerCoversFrom,
  lockForRestore,
  openLedger,
  purgeLedger,
  rebuildHead,
  repairTornTail,
  readLedgerConfig,
  replayDeletions,
  unlockAfterRestore,
  verifyLedger,
} = await import("../src/lib/server/deletion-ledger.ts");
const { ADVANCE_GENERATION_SQL, compareWithReference, pushReference, referenceFromEnv, referenceInstance, signReference } = await import(
  "../src/lib/server/ledger-reference.ts"
);

/** External reference (required in production): read, compare, push — the same rules as the application. */
function adapterOrFail() {
  const adapter = referenceFromEnv(process.env);
  if (!adapter && process.env.NODE_ENV === "production") throw Object.assign(new Error("reference_missing"), { code: "reference_missing" });
  return adapter;
}
async function checkReference(adapter, config, entries, generation) {
  if (!adapter) return undefined;
  const verdict = compareWithReference(config.keys, referenceInstance(process.env), entries, generation, await adapter.read());
  if (!verdict.ok) throw Object.assign(new Error(verdict.code), { code: verdict.code });
  return verdict;
}
async function pushState(adapter, config, entries, generation) {
  if (!adapter) return;
  const last = entries.at(-1);
  const state = signReference(config.keys, config.activeKid, { instance: referenceInstance(process.env), epoch: last.epoch, seq: last.seq, lastMac: last.mac, generation });
  await pushReference(adapter, config.keys, state);
}

const [command, ...args] = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

async function withDb(fn) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function readAnchorUnchecked(client) {
  const { rows } = await client.query("SELECT epoch, seq, mac FROM deletion_ledger_anchor WHERE id = 1");
  return rows[0] ?? null;
}

async function currentGeneration(client) {
  return Number((await client.query(CURRENT_GENERATION_SQL)).rows[0]?.g ?? 0);
}

/** The anchor travels in every database backup; it counts only with a valid signature and a reachable generation. */
async function readAnchor(client, config) {
  const anchor = await readAnchorUnchecked(client);
  checkAnchor(config, anchor, await currentGeneration(client));
  return anchor;
}

/** Forward only, bound to the next database generation. */
async function writeAnchor(client, config, anchor, at = new Date()) {
  const gen = Number((await client.query(GENERATION_SQL)).rows[0].g);
  await client.query(ANCHOR_SQL, [anchor.epoch, anchor.seq, anchorMacOf(config, anchor, at, config.activeKid, gen)]);
  return gen;
}

async function main() {
  const config = readLedgerConfig(process.env);
  if (command === "lock") return lockForRestore(config);
  if (command === "unlock") return unlockAfterRestore(config);
  if (command === "purge") return console.log(JSON.stringify({ removed: purgeLedger(config) }));
  if (command === "init") {
    if (process.env.AMANAH_LEDGER_INIT !== "yes") {
      console.error("✗ init requires AMANAH_LEDGER_INIT=yes");
      process.exit(2);
    }
    if (verifyLedger(config).length > 0) {
      console.error("✗ ledger exists");
      process.exit(1);
    }
    // A database that already carries an anchor was run with a ledger: that is a loss, not a first start
    // (Fable NP2-H1). Only accept-loss (new epoch, refuses older backups) is the way then.
    if (process.env.DATABASE_URL) {
      const existing = await withDb((client) => readAnchorUnchecked(client));
      if (existing) throw Object.assign(new Error("anchor_exists"), { code: "anchor_exists" });
    }
    const adapter = adapterOrFail();
    if (adapter && (await adapter.read()).state) {
      // The external reference already knows a ledger for this instance: this is a loss, not a first start.
      throw Object.assign(new Error("reference_exists"), { code: "reference_exists" });
    }
    const created = initLedger(config);
    let generation = 0;
    if (process.env.DATABASE_URL) generation = await withDb((client) => writeAnchor(client, config, anchorOf(created)));
    await pushState(adapter, config, created, generation);
    return console.log(JSON.stringify({ initialised: true, anchor: Boolean(process.env.DATABASE_URL), reference: Boolean(adapter) }));
  }
  if (command === "confirm-fresh") {
    const external = option("external");
    if (!external) {
      console.error("✗ confirm-fresh requires --external=PATH (head.json of the newest copy kept off the server)");
      process.exit(2);
    }
    const info = confirmFreshness(config, external, new Date(), args.includes("--same-as-restored-copy"));
    return console.log(JSON.stringify({ confirmed: true, ...info }));
  }
  if (command === "sign-anchor") {
    if (process.env.AMANAH_LEDGER_REPAIR !== "yes") {
      console.error("✗ sign-anchor requires AMANAH_LEDGER_REPAIR=yes");
      process.exit(2);
    }
    const external = option("external");
    if (!external) {
      console.error("✗ sign-anchor requires --external=PATH (head.json of the newest copy kept off the server)");
      process.exit(2);
    }
    return withDb(async (client) => {
      const anchor = await readAnchorUnchecked(client);
      if (!anchor) return console.log(JSON.stringify({ signed: false, reason: "no_anchor" }));
      verifyLedger(config, anchor);
      // Checks origin and age of the external copy like confirm-fresh, then signs with ITS time: the database is
      // treated as possibly old (restore detection: sessions end, password changes after it are reapplied).
      const info = confirmFreshness(config, external, new Date());
      await writeAnchor(client, config, anchor, info.externalAt ? new Date(info.externalAt) : new Date(0));
      console.log(JSON.stringify({ signed: true, signedAt: info.externalAt }));
    });
  }
  if (command === "repair-tail" || command === "rebuild-head") {
    if (process.env.AMANAH_LEDGER_REPAIR !== "yes") {
      console.error(`✗ ${command} requires AMANAH_LEDGER_REPAIR=yes`);
      process.exit(2);
    }
    return withDb(async (client) => {
      const anchor = await readAnchor(client, config);
      if (command === "rebuild-head") {
        rebuildHead(config, anchor);
        return console.log(JSON.stringify({ rebuilt: true }));
      }
      console.log(JSON.stringify({ repaired: repairTornTail(config, anchor) }));
    });
  }
  if (command === "accept-loss") {
    if (process.env.AMANAH_LEDGER_ACCEPT_LOSS !== "yes") {
      console.error("✗ accept-loss requires AMANAH_LEDGER_ACCEPT_LOSS=yes");
      process.exit(2);
    }
    const entries = await withDb(async (client) => {
      const created = acceptLedgerLoss(config, await readAnchorUnchecked(client));
      await writeAnchor(client, config, anchorOf(created));
      return created;
    });
    return console.log(JSON.stringify({ epoch: entries[0].epoch, coversFrom: entries[0].coversFrom }));
  }
  if (command === "reference-status") {
    const adapter = adapterOrFail();
    if (!adapter) return console.log(JSON.stringify({ reference: "none" }));
    const read = await adapter.read();
    const entries = verifyLedger(config);
    const generation = process.env.DATABASE_URL ? await withDb((client) => currentGeneration(client)) : null;
    const verdict = compareWithReference(config.keys, referenceInstance(process.env), entries, generation, read);
    return console.log(JSON.stringify({ reference: adapter.kind, seq: read.state?.seq ?? null, counter: read.state?.counter ?? null, verdict }));
  }
  if (command === "verify") {
    const entries = verifyLedger(config);
    return console.log(JSON.stringify({ entries: entries.length, restorePending: isRestorePending(config) }));
  }
  if (command === "status") {
    const entries = await withDb(async (client) => verifyLedger(config, await readAnchor(client, config)));
    return console.log(JSON.stringify({ entries: entries.length, last: entries.at(-1)?.seq ?? null, epoch: entries.at(-1)?.epoch ?? null, heartbeat: headOf(config)?.at ?? null, coversFrom: entries.length ? ledgerCoversFrom(entries) : null, restorePending: isRestorePending(config) }));
  }
  if (command === "replay") {
    const given = option("backup-taken-at");
    const givenAt = given ? new Date(given) : undefined;
    if (givenAt && Number.isNaN(givenAt.getTime())) {
      console.error("✗ --backup-taken-at is not a time");
      process.exit(2);
    }
    const result = await withDb(async (client) => {
      // The anchor comes from the restored backup and is older than the ledger: that is expected. Its signed
      // time is the backup time; a file name or parameter cannot move it (Fable NP-H2).
      const dbAnchor = await readAnchor(client, config);
      const entries = verifyLedger(config, dbAnchor);
      if (entries.length === 0) throw Object.assign(new Error("ledger_missing"), { code: "ledger_missing" });
      // The ledger must not be behind the external reference (restored together with a snapshot, NP2-H2).
      const adapter = adapterOrFail();
      const verdict = await checkReference(adapter, config, entries, await currentGeneration(client));
      assertBackupCovered(entries, backupTimeFromAnchor(dbAnchor, givenAt));
      const db = {
        rows: async (sql) => (await client.query(sql)).rows,
        exec: async (sql, params) => (await client.query(sql, params)).rowCount ?? 0,
      };
      await client.query("BEGIN");
      try {
        const applied = await replayDeletions(db, config, entries, dbAnchor, true);
        const again = await replayDeletions(db, config, entries, { ...anchorOf(entries), mac: anchorMacOf(config, anchorOf(entries), new Date(), config.activeKid, 0) });
        const left = again.accounts + again.folders + again.versions + again.consents + (again.credentials ?? 0);
        if (left !== 0) throw new Error("replay_not_stable");
        if (verdict?.databaseRestored) await client.query(ADVANCE_GENERATION_SQL, [verdict.referenceGeneration]);
        const generation = await writeAnchor(client, config, anchorOf(entries));
        await client.query("COMMIT");
        touchMarks(config, entries);
        await pushState(adapter, config, entries, generation);
        return applied;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
    return console.log(JSON.stringify(result));
  }
  console.error("✗ unknown command");
  process.exit(2);
}

try {
  await main();
} catch (error) {
  // Codes only: messages of database errors can contain connection details.
  console.error(`✗ ${error?.code ?? error?.name ?? "unknown"}`);
  process.exit(1);
}
