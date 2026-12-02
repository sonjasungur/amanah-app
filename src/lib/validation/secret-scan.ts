import { ART_LABELS, detectSecrets, removeSicher, type SecretArt } from "@/lib/validation/secret-guard";
import { DATE_KEY, ID_KEY, isDateValue, SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";

/**
 * Walking a folder for the secret check, shared by the server (lib/server/secret-write-check.ts) and
 * the client (save refusal, import, merge of local data; Fable S4). Only paths and kinds leave this
 * module, never a value. Object keys are reported as "<path>.{Schlüssel}" (the key itself may be the
 * secret), whole numbers with 12+ digits are checked as digits (Fable N24).
 */
export interface SecretPathFinding {
  path: string;
  art: SecretArt;
}

export const KEY_MARK = "{Schlüssel}";

/** `date`: the value of a date field (checked for the date format, Fable N28). */
export type FolderText = { path: string; text: string; date?: true };

export function collectTexts(value: unknown, path: string, out: FolderText[] = [], key = ""): FolderText[] {
  if (typeof value === "string") {
    if (DATE_KEY.test(key)) out.push({ path, text: value, date: true });
    else if (!ID_KEY.test(key)) out.push({ path, text: value });
  } else if (typeof value === "number") {
    if (Number.isFinite(value) && Math.abs(value) >= 1e11) out.push({ path, text: String(Math.trunc(Math.abs(value))) });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => collectTexts(v, `${path}[${i}]`, out, key));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out.push({ path: `${path}.${KEY_MARK}`, text: k });
      // A key that looks like a secret does not appear in the paths of its values either.
      collectTexts(v, `${path}.${k.length > 60 || (k.length > 3 && detectSecrets(k).length) ? "…" : k}`, out, k);
    }
  }
  return out;
}

/** All texts of the checked sections (for "already stored"). */
export function folderTextSet(data: Partial<Record<string, unknown>> | null | undefined): Set<string> {
  const set = new Set<string>();
  for (const section of SECRET_CHECKED_SECTIONS) for (const t of collectTexts(data?.[section], section)) set.add(t.text);
  return set;
}

/** "sicher" hits in the checked sections, leaving out texts in `known` (e.g. what the account already holds). */
export function sicherFindings(data: Partial<Record<string, unknown>>, known?: Set<string>): SecretPathFinding[] {
  const findings: SecretPathFinding[] = [];
  for (const section of SECRET_CHECKED_SECTIONS) {
    if (!(section in data)) continue;
    for (const { path, text, date } of collectTexts(data[section], section)) {
      if ((date && isDateValue(text)) || known?.has(text)) continue;
      for (const hit of detectSecrets(text)) if (hit.klasse === "sicher") findings.push({ path, art: hit.art });
    }
  }
  return findings;
}

export const SECTION_LABELS: Record<string, string> = {
  janazahWishes: "Janazah",
  ghuslKafan: "Ghusl und Kafan",
  burialPreference: "Bestattung",
  debtsAmanah: "Schulden und Amanah",
  assets: "Vermögen",
  sadaqaJariya: "Sadaqa Jariya",
  donations: "Spenden",
  barzakhPlan: "Barzakh-Plan",
  digitalLegacy: "Digitaler Nachlass",
  powerOfAttorney: "Vollmacht",
  familyMessage: "Familienbrief",
  emergencyCard: "Notfallkarte",
  medicalWishes: "Medizinische Wünsche",
  careDirective: "Betreuungsverfügung",
  documents: "Dokumente",
  inheritanceProfile: "Erbprofil",
  testamentPreparation: "Testament",
  importantInstructions: "Wichtige Hinweise",
  familyMembers: "Personen",
  userProfile: "Profil",
  familyConversation: "Familiengespräch",
};

/** "Dokumente, Eintrag 1, Feld „location“ (PIN)" – the place and kind, never the value. */
export function findingLabel(f: { path: string; art?: SecretArt }): string {
  const [section, ...rest] = f.path.split(/[.[]/);
  const parts = [SECTION_LABELS[section] ?? section];
  for (const piece of rest) {
    if (/^\d+\]$/.test(piece)) parts.push(`Eintrag ${Number(piece.slice(0, -1)) + 1}`);
    else if (piece === KEY_MARK) parts.push("Feldname");
    else if (piece) parts.push(`Feld „${piece}“`);
  }
  return `${parts.join(", ")}${f.art ? ` (${ART_LABELS[f.art]})` : ""}`;
}

function parsePath(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) out.push(m[2] !== undefined ? Number(m[2]) : m[1]);
  return out;
}

/**
 * The data with every marked part at the given paths replaced by "[entfernt]" (texts) or removed
 * (numbers). Immutable; other values stay as they are. Object keys cannot be repaired this way.
 */
export function withoutMarked<T>(data: T, findings: readonly { path: string }[]): T {
  let out: unknown = data;
  for (const { path } of findings) {
    if (path.includes(KEY_MARK)) continue;
    out = update(out, parsePath(path), (v) => (typeof v === "string" ? removeSicher(v) : typeof v === "number" ? undefined : v));
  }
  return out as T;
}

function update(node: unknown, keys: (string | number)[], fn: (v: unknown) => unknown): unknown {
  if (!keys.length) return fn(node);
  const [k, ...rest] = keys;
  if (Array.isArray(node) && typeof k === "number" && k < node.length) {
    const copy = node.slice();
    copy[k] = update(node[k], rest, fn);
    return copy;
  }
  if (node && typeof node === "object" && typeof k === "string" && Object.hasOwn(node, k)) {
    return { ...(node as Record<string, unknown>), [k]: update((node as Record<string, unknown>)[k], rest, fn) };
  }
  return node;
}

/** Fable N32: date fields that hold no date (old values such as "ca. 1950"), for the import notice. */
export function nonDateFindings(data: Partial<Record<string, unknown>>): { path: string }[] {
  const out: { path: string }[] = [];
  for (const section of SECRET_CHECKED_SECTIONS) {
    if (!(section in data)) continue;
    for (const t of collectTexts(data[section], section)) if (t.date && !isDateValue(t.text)) out.push({ path: t.path });
  }
  return out;
}

/** The data with the given (date) fields emptied. Immutable. */
export function withEmptied<T>(data: T, fields: readonly { path: string }[]): T {
  let out: unknown = data;
  for (const { path } of fields) out = update(out, parsePath(path), (v) => (typeof v === "string" ? "" : v));
  return out as T;
}
