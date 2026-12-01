import type { AmanahOrdnerData } from "@/lib/domain/types";
import { SECRET_WITHHELD, looksSecret } from "@/lib/validation/secret-guard";
import { PROTECTED_SECTIONS } from "@/lib/validation/protected-sections";

/**
 * Fable R4: one place that cleans the data before any output (PDF documents incl. "Nächste Schritte",
 * emergency package, readable export, emergency info, overall document, preview, family-letter draft).
 * Every text in the protected sections (Janazah, burial, Ghusl/Kafan, prayer, debts, assets, donations,
 * Barzakh, digital legacy, power of attorney) and the family letter that
 * looks like a secret (lib/validation/secret-guard.ts, block or warn) is replaced by the withheld note.
 * Stored data is not changed. Ids and dates are left as they are.
 */
const SECTIONS = [...PROTECTED_SECTIONS, "familyMessage"] as const;

const KEEP = (key: string) => /(^id$|Id$|^birthDate$|^updatedAt$)/.test(key);

function clean(value: unknown, key = ""): unknown {
  if (typeof value === "string") return !KEEP(key) && looksSecret(value) ? SECRET_WITHHELD : value;
  if (Array.isArray(value)) return value.map((v) => clean(v, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, clean(v, k)]));
  }
  return value;
}

const marker = new WeakSet<object>();

export function sanitizeForOutput<T extends Partial<AmanahOrdnerData>>(data: T): T {
  if (marker.has(data)) return data;
  const out = { ...data } as Record<string, unknown>;
  for (const section of SECTIONS) if (section in out) out[section] = clean(out[section]);
  // Names of people that may be typed into lists: kept as they are, but checked like the rest.
  if (Array.isArray(out.familyMembers)) {
    out.familyMembers = (out.familyMembers as { name?: string }[]).map((m) => (m.name && looksSecret(m.name) ? { ...m, name: SECRET_WITHHELD } : m));
  }
  marker.add(out);
  return out as T;
}
