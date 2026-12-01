import { printSafe } from "@/lib/validation/secret-guard";
import type {
  AmanahOrdnerData,
  GhuslKafanStructured,
  GhuslKafanWishes,
  GhuslPresence,
  GhuslWasher,
  JanazahWishes,
  KafanCloth,
  KafanScent,
} from "@/lib/domain/types";
import { applyExclusive, normalizePersonRefs, personRefNames } from "@/lib/vorsorge/person-refs";

/**
 * AP22 EA-11.2: Ghusl and Kafan in one place (D-20, D-21). Fixed rules are information, never a choice;
 * only real room for own wishes is asked, with the options of the research
 * (recherche/JANAZAH-GHUSL-KAFAN-FRAUEN.md §5.2/§5.4, unreviewed draft).
 *
 * Old free texts from the Janazah assistant and the first "Ghusl & Kafan" page are never changed or
 * dropped: they stay in their fields, are shown as "Früher eingetragen" and printed until the person
 * deletes them on purpose.
 */

/**
 * Neutral labels (Fable M6). Religious remarks on the options (e.g. what the schools allow) are
 * unreviewed and come from /api/vorsorge/regeln with the preview switch only (rule-texts.ts, OPTION_NOTES).
 */
export const GHUSL_WASHER_LABELS: Record<GhuslWasher, string> = {
  team: "Das Waschteam meiner Moschee/Gemeinde oder des Bestatters",
  same_gender_person: "Bestimmte Person(en) gleichen Geschlechts",
  wife: "Meine Ehefrau (bei Männern)",
  husband: "Mein Ehemann (bei Frauen)",
  undecided: "Keine Festlegung",
};

export const GHUSL_PRESENCE_LABELS: Record<GhuslPresence, string> = {
  team_only: "Nur das Waschteam",
  trusted_helper: "Zusätzlich eine vertraute Person gleichen Geschlechts, die mithilft",
  spouse: "Meine Ehefrau / mein Ehemann, soweit das Waschteam zustimmt",
  family_decides: "Das soll meine Familie mit dem Waschteam entscheiden",
};

export const KAFAN_CLOTH_LABELS: Record<KafanCloth, string> = {
  provided: "Schlichtes weißes Baumwolltuch, das Gemeinde oder Bestatter stellt",
  own_prepared: "Ich habe ein Leichentuch vorbereitet",
};

export const KAFAN_SCENT_LABELS: Record<KafanScent, string> = {
  camphor: "Kampfer",
  musk: "Moschus",
  no_preference: "Keine Vorgabe",
};

export const FAMILY_FAREWELL_LABEL = "Darf meine Familie mich vor dem Schließen des Leichentuchs noch einmal sehen?";

const WASHERS = Object.keys(GHUSL_WASHER_LABELS) as GhuslWasher[];
const PRESENCES = Object.keys(GHUSL_PRESENCE_LABELS) as GhuslPresence[];
const CLOTHS = Object.keys(KAFAN_CLOTH_LABELS) as KafanCloth[];
const SCENTS = Object.keys(KAFAN_SCENT_LABELS) as KafanScent[];

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | "" => (allowed.includes(v as T) ? (v as T) : "");
const pickMany = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : [];

export function emptyGhuslKafanStructured(): GhuslKafanStructured {
  return { version: 1, washer: "", washerPeople: [], presence: [], presencePeople: [], cloth: "", clothLocation: "", scent: "", ghuslNotes: "" };
}

/** Keeps only known keys with fitting values; anything else from an import or an old copy is dropped. */
export function normalizeGhuslKafanStructured(raw: unknown): GhuslKafanStructured | undefined {
  if (!isObject(raw)) return undefined;
  return {
    version: 1,
    washer: pick(raw.washer, WASHERS),
    washerPeople: normalizePersonRefs(raw.washerPeople),
    presence: applyExclusive(pickMany(raw.presence, PRESENCES), ["team_only", "family_decides"]),
    presencePeople: normalizePersonRefs(raw.presencePeople),
    cloth: pick(raw.cloth, CLOTHS),
    clothLocation: text(raw.clothLocation).slice(0, 300),
    scent: pick(raw.scent, SCENTS),
    ghuslNotes: text(raw.ghuslNotes).slice(0, 2000),
  };
}

/** Folder normalisation: every old field stays as it is; the structured part is cleaned if present. */
export function normalizeGhuslKafan(g: GhuslKafanWishes): GhuslKafanWishes {
  const wishes = normalizeGhuslKafanStructured(g.wishes);
  const { wishes: _drop, ...rest } = g;
  void _drop;
  return wishes ? { ...rest, wishes } : rest;
}

/** The structured wishes, or an empty form. Old free texts are not interpreted (they stay visible). */
export function ghuslKafanStructured(g: GhuslKafanWishes): GhuslKafanStructured {
  return normalizeGhuslKafanStructured(g.wishes) ?? emptyGhuslKafanStructured();
}

export interface LegacyEntry {
  section: "janazahWishes" | "ghuslKafan" | "burialPreference";
  key: string;
  label: string;
  value: string;
}

const LEGACY_JANAZAH: readonly { key: keyof JanazahWishes; label: string }[] = [
  { key: "ghusl", label: "Wünsche zur Waschung (Ghusl)" },
  { key: "preferredGhuslPersons", label: "Bevorzugte Personen oder Organisation für Ghusl" },
  { key: "genderSpecificWishes", label: "Geschlechtsspezifische Wünsche" },
  { key: "kafan", label: "Wünsche zum Kafan (Leichentuch)" },
];

const LEGACY_GHUSL: readonly { key: keyof GhuslKafanWishes; label: string }[] = [
  { key: "whoMayBePresent", label: "Wer darf anwesend sein?" },
  { key: "preferredGhuslTeam", label: "Bevorzugtes Ghusl-Team" },
  { key: "spouseNote", label: "Ehepartner-Hinweis" },
];

/**
 * Fable N11: deleting a shown old text clears every former place that holds the same text (the list
 * shows it once), so it does not reappear from the second place.
 */
export function clearLegacyGhuslText(data: Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan">, value: string): Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan"> {
  const same = (v: unknown) => text(v).trim().toLowerCase() === value.trim().toLowerCase();
  const janazahWishes = { ...data.janazahWishes };
  const ghuslKafan = { ...data.ghuslKafan };
  for (const { key } of LEGACY_JANAZAH) if (same(janazahWishes[key])) (janazahWishes as Record<string, unknown>)[key] = "";
  for (const { key } of LEGACY_GHUSL) if (same(ghuslKafan[key])) (ghuslKafan as Record<string, unknown>)[key] = "";
  return { janazahWishes, ghuslKafan };
}

/** Old free texts on Ghusl and Kafan that still hold something, from both former places (D-20, D-21). */
export function legacyGhuslKafanEntries(data: Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan">): LegacyEntry[] {
  const fromJanazah = LEGACY_JANAZAH.flatMap(({ key, label }) => {
    const value = text(data.janazahWishes[key]).trim();
    return value ? [{ section: "janazahWishes" as const, key, label, value }] : [];
  });
  const fromGhusl = LEGACY_GHUSL.flatMap(({ key, label }) => {
    const value = text(data.ghuslKafan[key]).trim();
    return value ? [{ section: "ghuslKafan" as const, key, label, value }] : [];
  });
  // The same text in both places (e.g. copied once) is shown and printed only once.
  const seen = new Set<string>();
  return [...fromJanazah, ...fromGhusl].filter((e) => {
    const k = e.value.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const FAREWELL: Record<string, string> = { yes: "Ja", no: "Nein", conditional: "Unter Bedingungen" };
/** Fable R2: the stricter print check (also beginnings of secrets). */
const safe = (v: string): string | null => printSafe(v);

/** Rows for every output (PDF, emergency package, preview). New structure first, old texts as "früher eingetragen". */
export function ghuslKafanRows(data: Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan" | "familyMembers">): [string, string | null][] {
  const g = data.ghuslKafan;
  const w = ghuslKafanStructured(g);
  const members = data.familyMembers ?? [];
  const washerNames = personRefNames(w.washerPeople, members);
  const helperNames = personRefNames(w.presencePeople, members);
  const rows: [string, string | null][] = [
    ["Wer die Waschung übernehmen soll", w.washer ? GHUSL_WASHER_LABELS[w.washer] + (w.washer === "same_gender_person" && washerNames.length ? `: ${washerNames.join(", ")}` : "") : null],
    ["Wer dabei sein soll", w.presence.length ? w.presence.map((p) => GHUSL_PRESENCE_LABELS[p] + (p === "trusted_helper" && helperNames.length ? ` (${helperNames.join(", ")})` : "")).join("; ") : null],
    ["Weitere Hinweise zur Waschung", safe(w.ghuslNotes)],
    ["Zusätzliche Wünsche zur Würde", safe(text(g.dignityBoundaries))],
    ["Leichentuch", w.cloth ? KAFAN_CLOTH_LABELS[w.cloth] + (w.cloth === "own_prepared" && w.clothLocation.trim() ? ` – aufbewahrt: ${safe(w.clothLocation)}` : "") : null],
    ["Duft", w.scent ? KAFAN_SCENT_LABELS[w.scent] : null],
    ["Abschied der Familie", g.familyFarewell ? FAREWELL[g.familyFarewell] ?? null : null],
    ["Bedingungen", safe(text(g.familyFarewellConditions))],
    ["Zusätzliche Hinweise", safe(text(g.notes))],
  ];
  for (const legacy of legacyGhuslKafanEntries(data)) rows.push([`${legacy.label} (früher eingetragen)`, safe(legacy.value)]);
  return rows;
}

/** Something about Ghusl or Kafan is entered (new structure or old texts). */
export function hasGhuslKafanContent(data: Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan" | "familyMembers">): boolean {
  return ghuslKafanRows(data).some(([, v]) => v !== null);
}
