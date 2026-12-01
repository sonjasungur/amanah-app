import { SECRET_WITHHELD, isSecretLike } from "@/lib/validation/secret-like";
import type { AmanahOrdnerData, BurialChoice, BurialCriterion, BurialDecision, BurialPlaceKind, BurialPreference, JanazahWishes } from "@/lib/domain/types";
import { BELEG_LABELS, BUNDESLAENDER, REPATRIATION_COUNTRIES, TRANSPORT_LABELS, type ChecklistEntry, type ChecklistResult, type ChecklistTarget, type Transport } from "@/lib/burial/checklists";
import type { LegacyEntry } from "@/lib/vorsorge/ghusl-kafan-wishes";

/**
 * AP22 EA-13.1: burial in Germany or repatriation as one guided decision with first wish and
 * alternative (Datenlandkarte §3, §4.3). It replaces four yes/no answers in two places that could
 * contradict each other (D-22). Those answers and the old note fields stay untouched; until the person
 * saves the new form, the decision is derived from them, and a contradiction is shown, never resolved
 * silently (§7 R-3). Wasiyya records wishes; it organises nothing itself.
 */

export const BURIAL_KIND_LABELS: Record<BurialPlaceKind, string> = {
  germany: "In Deutschland",
  repatriation: "Überführung in ein anderes Land",
  open: "Noch offen",
};

export const ALTERNATIVE_KIND_LABELS: Record<BurialPlaceKind | "none", string> = { ...BURIAL_KIND_LABELS, none: "Keine Alternative" };

export const CRITERIA_LABELS: Record<BurialCriterion, string> = {
  near_family: "Nähe zur Familie und Grabbesuch",
  fast_burial: "Schnelle Beisetzung",
  costs: "Kosten",
  muslim_graveyard: "Muslimisches Grabfeld verfügbar",
  eternal_rest: "Ruhezeit / ewige Ruhe",
  homeland: "Verbundenheit mit dem Herkunftsland",
};

/** Offered criteria: "muslimisches Grabfeld" has its own question (Fable N9); old answers stay readable. */
export const CRITERIA_OFFERED: Record<Exclude<BurialCriterion, "muslim_graveyard">, string> = {
  near_family: CRITERIA_LABELS.near_family,
  fast_burial: CRITERIA_LABELS.fast_burial,
  costs: CRITERIA_LABELS.costs,
  eternal_rest: CRITERIA_LABELS.eternal_rest,
  homeland: CRITERIA_LABELS.homeland,
};

export const MUSLIM_GRAVEYARD_LABELS: Record<NonNullable<Exclude<BurialDecision["muslimGraveyard"], "">>, string> = {
  wanted: "Gewünscht",
  if_possible: "Wenn möglich",
  not_important: "Nicht wichtig",
};

export const FAMILY_GRAVE_LABELS: Record<NonNullable<Exclude<BurialDecision["familyGraveStatus"], "">>, string> = {
  exists: "Familiengrab vorhanden",
  none: "Kein Familiengrab",
  unknown: "Weiß ich nicht",
};

/** EA-13: shown on the page, in the assistant and in print. */
export const NOT_CARRIED_OUT =
  "Wasiyya hält deine Wünsche und die Unterlagen fest. Beantragen, überführen und bestatten tun Angehörige, Bestatter und Behörden; Wasiyya führt nichts selbst durch.";

/** Practical note only (Fable M6): no religious weighing in the label. */
export const REPATRIATION_NOTE =
  "Eine Überführung dauert meist mehrere Tage und kostet deutlich mehr. Besprich die Abwägung mit deiner Familie und einem Imam.";

const KINDS = Object.keys(BURIAL_KIND_LABELS) as BurialPlaceKind[];
const CRITERIA = Object.keys(CRITERIA_LABELS) as BurialCriterion[];

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | "" => (allowed.includes(v as T) ? (v as T) : "");

function normalizeChoice(raw: unknown, allowNone: boolean): BurialDecision["alternative"] {
  const r = isObject(raw) ? raw : {};
  const kind = allowNone && r.kind === "none" ? "none" : pick(r.kind, KINDS);
  if (kind !== "repatriation") return { kind };
  const country = pick(r.country, Object.keys(REPATRIATION_COUNTRIES));
  const countryOther = country === "other" ? text(r.countryOther).slice(0, 100) : "";
  return { kind, ...(country ? { country } : {}), ...(countryOther ? { countryOther } : {}) };
}

export function emptyBurialDecision(): BurialDecision {
  return { version: 1, first: { kind: "" }, alternative: { kind: "" }, bundesland: "", transport: "", criteria: [], muslimGraveyard: "", familyGraveStatus: "", notes: "" };
}

export function normalizeBurialDecision(raw: unknown): BurialDecision | undefined {
  if (!isObject(raw)) return undefined;
  return {
    version: 1,
    first: normalizeChoice(raw.first, false) as BurialChoice,
    alternative: normalizeChoice(raw.alternative, true),
    bundesland: pick(raw.bundesland, Object.keys(BUNDESLAENDER)),
    transport: pick(raw.transport, Object.keys(TRANSPORT_LABELS) as Transport[]),
    criteria: Array.isArray(raw.criteria) ? CRITERIA.filter((c) => (raw.criteria as unknown[]).includes(c)) : [],
    muslimGraveyard: pick(raw.muslimGraveyard, ["wanted", "if_possible", "not_important"] as const),
    familyGraveStatus: pick(raw.familyGraveStatus, ["exists", "none", "unknown"] as const),
    notes: text(raw.notes).slice(0, NOTES_MAX),
    ...(raw.firstConfirmed === true ? { firstConfirmed: true } : {}),
  };
}

/** Longer notes are refused in the form (maxLength) instead of being cut silently. */
export const NOTES_MAX = 5000;

type Data = Pick<AmanahOrdnerData, "janazahWishes" | "burialPreference">;

/** Both "Germany" and "repatriation" answered yes somewhere (D-22). */
function legacyWishes(data: Data): { germany: boolean; repatriation: boolean; unsure: boolean } {
  const j = data.janazahWishes;
  const b = data.burialPreference;
  return {
    germany: j.burialGermany === true || b?.burialGermanyPreferred === true,
    repatriation: j.repatriation === "yes" || b?.repatriationPreferred === true,
    unsure: j.repatriation === "unsure",
  };
}

/**
 * Derives the decision from the old answers. Pure and repeatable; the old fields are not touched.
 * Repatriation yes → repatriation; else Germany yes → Germany; both → open (contradiction);
 * "unsure" → open. Muslim grave field and family grave are taken over as far as they are clear.
 */
export function deriveBurialDecision(data: Data): BurialDecision {
  const result = emptyBurialDecision();
  const w = legacyWishes(data);
  if (w.germany && w.repatriation) result.first = { kind: "open" };
  else if (w.repatriation) result.first = { kind: "repatriation" };
  else if (w.germany) result.first = { kind: "germany" };
  else if (w.unsure) result.first = { kind: "open" };
  const j = data.janazahWishes;
  if (j.muslimGraveyard === true) result.muslimGraveyard = "wanted";
  if (j.muslimGraveyard === false) result.muslimGraveyard = "not_important";
  // The free text "Familiengrab" is not interpreted (it may say "keins"); it stays as it is.
  return result;
}

export function hasSavedBurialDecision(j: JanazahWishes): boolean {
  return normalizeBurialDecision(j.burial) !== undefined;
}

/** The person chose the first wish themselves (not only saved a derived one while changing something else). */
export function isFirstWishConfirmed(j: JanazahWishes): boolean {
  return normalizeBurialDecision(j.burial)?.firstConfirmed === true;
}

/** The alternative only counts while there is a first wish other than "open" (the form hides it otherwise). */
export function effectiveAlternative(d: BurialDecision): BurialDecision["alternative"] {
  return d.first.kind && d.first.kind !== "open" ? d.alternative : { kind: "" };
}

/** The saved decision, or the one derived from the old answers (read fallback, §7 R-5). */
export function burialDecision(data: Data): BurialDecision {
  return normalizeBurialDecision(data.janazahWishes.burial) ?? deriveBurialDecision(data);
}

/** Contradictions the person should check. Never resolved automatically. */
export function burialConflicts(data: Data): string[] {
  const conflicts: string[] = [];
  if (!isFirstWishConfirmed(data.janazahWishes)) {
    const w = legacyWishes(data);
    if (w.germany && w.repatriation) conflicts.push("Früher wurde sowohl „Beisetzung in Deutschland“ als auch „Überführung“ mit Ja beantwortet. Bitte lege fest, was dein erster Wunsch ist.");
  }
  const d = burialDecision(data);
  const alt = effectiveAlternative(d);
  if (d.first.kind && d.first.kind !== "open" && alt.kind === d.first.kind && (d.first.kind === "germany" || alt.country === d.first.country)) {
    conflicts.push("Die Alternative ist dieselbe wie der erste Wunsch.");
  }
  return conflicts;
}

/** Old yes/no answers that the guided decision replaces (D-22). */
const LEGACY_DECISION_KEYS: readonly string[] = ["burialGermany", "repatriation", "muslimGraveyard", "burialGermanyPreferred", "repatriationPreferred"];

export function placeLabel(choice: { kind: BurialPlaceKind | "none" | ""; country?: string; countryOther?: string }): string | null {
  if (!choice.kind) return null;
  if (choice.kind === "none") return ALTERNATIVE_KIND_LABELS.none;
  if (choice.kind !== "repatriation") return BURIAL_KIND_LABELS[choice.kind];
  const country = choice.country === "other" ? (choice.countryOther?.trim() ? safe(choice.countryOther) : null) || "anderes Land" : choice.country ? REPATRIATION_COUNTRIES[choice.country] : null;
  return country ? `Überführung nach ${country}` : "Überführung (Land noch nicht gewählt)";
}

const BOOL = (v: boolean | null | undefined) => (v === true ? "Ja" : v === false ? "Nein" : "");
const REPATRIATION = { yes: "Ja", no: "Nein", unsure: "Unsicher", "": "" } as const;

const LEGACY_JANAZAH: readonly { key: keyof JanazahWishes; label: string; value: (j: JanazahWishes) => string }[] = [
  { key: "burialGermany", label: "Beisetzung in Deutschland?", value: (j) => BOOL(j.burialGermany) },
  { key: "repatriation", label: "Überführung ins Ausland", value: (j) => REPATRIATION[j.repatriation] ?? "" },
  { key: "muslimGraveyard", label: "Wunsch nach muslimischem Grabfeld?", value: (j) => BOOL(j.muslimGraveyard) },
  { key: "burialCountryNotes", label: "Bestattung in Deutschland oder anderem Land – Hinweise", value: (j) => text(j.burialCountryNotes) },
  { key: "repatriationNotes", label: "Hinweise zur Überführung ins Ausland", value: (j) => text(j.repatriationNotes) },
  { key: "documentNotes", label: "Hinweise zu benötigten Dokumenten", value: (j) => text(j.documentNotes) },
];

const LEGACY_BURIAL: readonly { key: keyof BurialPreference; label: string; value: (b: BurialPreference) => string }[] = [
  { key: "burialGermanyPreferred", label: "Beisetzung Deutschland bevorzugt?", value: (b) => BOOL(b.burialGermanyPreferred) },
  { key: "repatriationPreferred", label: "Überführung bevorzugt?", value: (b) => BOOL(b.repatriationPreferred) },
  { key: "decisionCriteria", label: "Entscheidungskriterien", value: (b) => text(b.decisionCriteria) },
  { key: "cityPlz", label: "Stadt / PLZ", value: (b) => text(b.cityPlz) },
  { key: "contactPerson", label: "Ansprechpartner", value: (b) => text(b.contactPerson) },
  { key: "costDocumentNotes", label: "Kosten- / Dokumente-Hinweise", value: (b) => text(b.costDocumentNotes) },
  { key: "familyNote", label: "Familienhinweis", value: (b) => text(b.familyNote) },
];

/** Old answers on burial and repatriation that still hold something, from both former places. */
export function legacyBurialEntries(data: Data): LegacyEntry[] {
  const fromJanazah = LEGACY_JANAZAH.flatMap(({ key, label, value }) => {
    const v = value(data.janazahWishes).trim();
    return v ? [{ section: "janazahWishes" as const, key, label, value: v }] : [];
  });
  const b = data.burialPreference;
  const fromBurial = b
    ? LEGACY_BURIAL.flatMap(({ key, label, value }) => {
        const v = value(b).trim();
        return v ? [{ section: "burialPreference" as const, key, label, value: v }] : [];
      })
    : [];
  return [...fromJanazah, ...fromBurial];
}

/** What a deleted old answer becomes: yes/no answers go back to "not answered". */
export function clearedBurialValue(key: string): string | null {
  return ["burialGermany", "muslimGraveyard", "burialGermanyPreferred", "repatriationPreferred"].includes(key) ? null : "";
}

const safe = (v: string): string | null => (v.trim() ? (isSecretLike(v) ? SECRET_WITHHELD : v.trim()) : null);

/** Rows for every output. New decision first, contradictions as "bitte prüfen", old answers as "früher eingetragen". */
export function burialRows(data: Data): [string, string | null][] {
  const d = burialDecision(data);
  const j = data.janazahWishes;
  const confirmed = isFirstWishConfirmed(j);
  const derived = !confirmed && Boolean(d.first.kind);
  const alt = effectiveAlternative(d);
  const rows: [string, string | null][] = [
    ["Erster Wunsch", placeLabel(d.first) ? `${placeLabel(d.first)}${derived ? " (aus früheren Angaben abgeleitet, bitte prüfen)" : ""}` : null],
    ["Alternative", placeLabel(alt)],
    ["Bundesland", BUNDESLAENDER[d.bundesland] ?? null],
    ["Transport bei Überführung", d.transport && (d.first.kind === "repatriation" || alt.kind === "repatriation") ? TRANSPORT_LABELS[d.transport] : null],
    ["Wichtig bei der Entscheidung", d.criteria.length ? d.criteria.map((c) => CRITERIA_LABELS[c]).join("; ") : null],
    ["Muslimisches Grabfeld", d.muslimGraveyard ? MUSLIM_GRAVEYARD_LABELS[d.muslimGraveyard] : null],
    ["Gewünschter Friedhof", safe(text(j.preferredCemetery))],
    ["Familiengrab", d.familyGraveStatus ? FAMILY_GRAVE_LABELS[d.familyGraveStatus] + (d.familyGraveStatus === "exists" && text(j.familyGrave).trim() ? `: ${safe(text(j.familyGrave))}` : "") : null],
    // Fable R1: the free text is always printed when it holds something, whatever the status says.
    ["Familiengrab (eigene Angabe)", d.familyGraveStatus !== "exists" ? safe(text(j.familyGrave)) : null],
    ["Zusätzliche Hinweise", safe(d.notes)],
  ];
  for (const c of burialConflicts(data)) rows.push(["Bitte prüfen", c]);
  // Once the person chose the first wish, the old yes/no answers to the same question are no longer
  // printed (they would contradict it); the form still shows them. Old free texts are always printed.
  for (const legacy of legacyBurialEntries(data)) {
    if (confirmed && LEGACY_DECISION_KEYS.includes(legacy.key)) continue;
    rows.push([`${legacy.label} (früher eingetragen)`, safe(legacy.value)]);
  }
  return rows;
}

/** One checklist per chosen target (first wish, then alternative), never a universal list. */
export function burialChecklistTargets(d: BurialDecision): { label: string; target: ChecklistTarget }[] {
  const targets: { label: string; target: ChecklistTarget }[] = [];
  const add = (choice: { kind: string; country?: string }, role: string) => {
    if (choice.kind === "germany") targets.push({ label: `${role}: In Deutschland`, target: { kind: "germany", bundesland: d.bundesland } });
    if (choice.kind === "repatriation" && choice.country) {
      targets.push({ label: `${role}: ${placeLabel(choice as BurialChoice)}`, target: { kind: "repatriation", country: choice.country, transport: d.transport, bundesland: d.bundesland } });
    }
  };
  add(d.first, "Erster Wunsch");
  add(effectiveAlternative(d), "Alternative");
  return targets;
}

/** One line of details for an entry: authority, source, who, note, condition, source link, date, status. */
export function checklistEntryDetail(e: ChecklistEntry): string {
  return [
    `Behörde: ${e.behoerde}`,
    `Bezugsquelle: ${e.bezugsquelle}`,
    `Wer: ${e.verantwortlich}`,
    e.bedingung ? `Gilt nur: ${e.bedingung}` : null,
    e.hinweis ? `Hinweis: ${e.hinweis}` : null,
    `Quelle: ${e.quelle_link}`,
    `Stand: ${e.stand}`,
    e.verifiziert ? "geprüft" : `ungeprüft${e.beleg && BELEG_LABELS[e.beleg] ? ` (${BELEG_LABELS[e.beleg]})` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface PrintedChecklist extends ChecklistResult {
  label: string;
}

/**
 * Checklists for print: per target the entries the server sent (only with the preview switch), or
 * nothing. `lookup` returns the loaded result of a target, or undefined when none was loaded.
 */
export function burialChecklists(data: Data, lookup: (target: ChecklistTarget) => ChecklistResult | undefined): PrintedChecklist[] {
  return burialChecklistTargets(burialDecision(data)).flatMap(({ label, target }) => {
    const result = lookup(target);
    return result ? [{ label, ...result }] : [];
  });
}

/** Something on burial is entered (new or old). */
export function hasBurialContent(data: Data): boolean {
  return burialRows(data).some(([, v]) => v !== null);
}

/** Folder normalisation: old fields untouched; the decision is cleaned if present. */
export function normalizeJanazahBurial(j: JanazahWishes): JanazahWishes {
  const burial = normalizeBurialDecision(j.burial);
  const { burial: _drop, ...rest } = j;
  void _drop;
  return burial ? { ...rest, burial } : rest;
}
