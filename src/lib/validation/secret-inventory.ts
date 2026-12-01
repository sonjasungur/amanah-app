/**
 * Owner order 01.12.2026 (preparation only): counts stored texts with secrets per field and kind,
 * for the dry run of a later clean-up (scripts/secret-inventory-dryrun.mjs). No values, no user ids:
 * only counts. Field paths are generalised (list positions become "[]"), so no entry can be identified.
 *
 * Has no imports on purpose: the script runs it with Node's type stripping and passes in the central
 * check (detectSecrets from secret-guard.ts), so there is no second rule set.
 */
export type InventoryHit = { klasse: string; art: string };
export type SecretInventory = Record<string, Record<string, number>>;

function walk(value: unknown, path: string, detect: (text: string) => InventoryHit[], out: SecretInventory) {
  if (typeof value === "string") {
    for (const hit of detect(value)) {
      const key = `${hit.klasse}:${hit.art}`;
      const row = (out[path] ??= {});
      row[key] = (row[key] ?? 0) + 1;
    }
  } else if (Array.isArray(value)) {
    for (const v of value) walk(v, `${path}[]`, detect, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, `${path}.${k}`, detect, out);
  }
}

export function inventorySecrets(
  folders: Iterable<Record<string, unknown>>,
  detect: (text: string) => InventoryHit[],
  sections: readonly string[],
): { folders: number; affected: number; fields: SecretInventory } {
  const fields: SecretInventory = {};
  let count = 0;
  let affected = 0;
  for (const folder of folders) {
    count++;
    const before = JSON.stringify(fields);
    for (const s of sections) if (folder && s in folder) walk(folder[s], s, detect, fields);
    if (JSON.stringify(fields) !== before) affected++;
  }
  return { folders: count, affected, fields };
}
