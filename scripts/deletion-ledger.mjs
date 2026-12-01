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
 *   sign-anchor                    signs an existing unsigned database anchor once after the migration, only if
 *                                  the ledger is intact and not behind it; needs AMANAH_LEDGER_REPAIR=yes
 * Exit 0 = fine. Requires Node >= 22.18 / 24 (native TypeScript type stripping).
 */
import pg from "pg";

const {
  acceptLedgerLoss,
  anchorOf,
  ANCHOR_SQL,
  anchorMacOf,
  checkAnchor,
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

/** The anchor travels in every database backup; it counts only with a valid signature. */
async function readAnchor(client, config) {
  const anchor = await readAnchorUnchecked(client);
  checkAnchor(config, anchor);
  return anchor;
}

const writeAnchor = (client, config, anchor) => client.query(ANCHOR_SQL, [anchor.epoch, anchor.seq, anchorMacOf(config, anchor)]);

async function main() {
  const config = readLedgerConfig(process.env);
  if (command === "lock") return lockForRestore(config);
  if (command === "unlock") return unlockAfterRestore(config);
  if (command === "purge") return console.log(JSON.stringify({ removed: purgeLedger(config) }));
  if (command === "sign-anchor") {
    if (process.env.AMANAH_LEDGER_REPAIR !== "yes") {
      console.error("✗ sign-anchor requires AMANAH_LEDGER_REPAIR=yes");
      process.exit(2);
    }
    return withDb(async (client) => {
      const anchor = await readAnchorUnchecked(client);
      if (!anchor) return console.log(JSON.stringify({ signed: false, reason: "no_anchor" }));
      verifyLedger(config, anchor);
      await writeAnchor(client, config, anchor);
      console.log(JSON.stringify({ signed: true }));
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
  if (command === "verify") {
    const entries = verifyLedger(config);
    return console.log(JSON.stringify({ entries: entries.length, restorePending: isRestorePending(config) }));
  }
  if (command === "status") {
    const entries = await withDb(async (client) => verifyLedger(config, await readAnchor(client, config)));
    return console.log(JSON.stringify({ entries: entries.length, coversFrom: entries.length ? ledgerCoversFrom(entries) : null, restorePending: isRestorePending(config) }));
  }
  if (command === "replay") {
    const takenAt = new Date(option("backup-taken-at") ?? "");
    if (Number.isNaN(takenAt.getTime())) {
      console.error("✗ replay requires --backup-taken-at=ISO-TIME");
      process.exit(2);
    }
    const result = await withDb(async (client) => {
      // The anchor comes from the restored backup and is older than the ledger: that is expected.
      const entries = openLedger(config, await readAnchor(client, config));
      assertBackupCovered(entries, takenAt);
      const db = {
        rows: async (sql) => (await client.query(sql)).rows,
        exec: async (sql, params) => (await client.query(sql, params)).rowCount ?? 0,
      };
      await client.query("BEGIN");
      try {
        const applied = await replayDeletions(db, config, entries);
        const again = await replayDeletions(db, config, entries);
        const left = again.accounts + again.folders + again.versions + again.consents;
        if (left !== 0) throw new Error("replay_not_stable");
        await writeAnchor(client, config, anchorOf(entries));
        await client.query("COMMIT");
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
