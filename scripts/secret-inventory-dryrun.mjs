#!/usr/bin/env node
/**
 * DRY RUN ONLY (owner order 01.12.2026): how many stored texts in all sections with texts (Fable S7) look like
 * an IBAN, card number, PIN, password or recovery code – per generalised field and kind.
 * Output: counts only. No values, no user ids, no keys. Nothing is written; there is no --apply.
 * A clean-up runs only after owner approval: the person is shown the marked old entry when opening
 * the area and removes it there (docs: see the Strang B report).
 *
 * Uses the central rules (src/lib/validation/secret-guard.ts) via Node's type stripping (Node >= 22.18 / 24).
 * Env: DATABASE_URL, AMANAH_DATA_KEYS (if rows are encrypted).
 */
import pg from "pg";

const { detectSecrets } = await import("../src/lib/validation/secret-guard.ts");
const { SECRET_CHECKED_SECTIONS } = await import("../src/lib/validation/protected-sections.ts");
const { inventorySecrets } = await import("../src/lib/validation/secret-inventory.ts");
const { parseKeyring, isEncryptedEnvelope, decryptJson } = await import("../src/lib/server/data-encryption.ts");

const keyring = parseKeyring(process.env);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000 });
await client.connect();
let unreadable = 0;
try {
  await client.query("BEGIN READ ONLY");
  const { rows } = await client.query("SELECT user_id, data FROM amanah_data");
  await client.query("COMMIT");
  const folders = rows.flatMap((row) => {
    try {
      if (isEncryptedEnvelope(row.data)) {
        if (!keyring) throw new Error("no key");
        return [decryptJson(row.data, row.user_id, keyring)];
      }
      return [row.data];
    } catch {
      unreadable += 1;
      return [];
    }
  });
  const result = inventorySecrets(folders, (t) => detectSecrets(t), [...SECRET_CHECKED_SECTIONS]);
  console.log(JSON.stringify({ ...result, unreadable }, null, 2));
} finally {
  await client.end();
}
