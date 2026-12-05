import type { AmanahOrdnerData } from "@/lib/domain/types";
import { outputSafe } from "@/lib/validation/secret-guard";
import { ID_KEY, SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";

/**
 * Fable R4 / S7: one place that cleans the data before any output (PDF documents incl. "Nächste
 * Schritte", emergency package, readable and JSON emergency export, emergency info, overall document,
 * preview, family-letter draft, AI context). Every text of every section with texts of the person
 * (lib/validation/protected-sections.ts: Janazah … power of attorney, family letter, emergency card,
 * medical wishes, care directive, documents incl. their storage place, inheritance profile, testament,
 * instructions, family members, profile, family conversation) is checked: a "sicher" hit withholds the
 * text, a "verdacht" hit only its own part (Fable S6). Stored data is not changed. Ids stay.
 */
function clean(value: unknown, key = ""): unknown {
  // Dates are checked like every text (Fable N28); only ids stay as they are.
  if (typeof value === "string") return ID_KEY.test(key) ? value : outputSafe(value);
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
  for (const section of SECRET_CHECKED_SECTIONS) if (section in out) out[section] = clean(out[section]);
  marker.add(out);
  return out as T;
}
