import { ghuslKafanArticles } from "@/lib/knowledge/ghusl-kafan";
import { islamicSources } from "@/lib/knowledge/sources";
import { HELP_TOPICS } from "@/lib/content/help-topics";
import { getCentreArticle } from "@/modules/islamic-knowledge/full-articles/rubrics";
import janazahResearch from "./content/hilfetexte-janazah.json";
import krankheitResearch from "./content/hilfetexte-krankheit.json";
import sourceCheck from "./content/korrekturen-quellenpruefung-20261201.json";
import { isActiveWithhold } from "@/modules/islamic-knowledge/full-articles/withheld";
import { contentHash, isEditoriallyReleased, isReleased } from "@/modules/islamic-knowledge/full-articles/release";
import { detectAreas } from "@/lib/release/content-areas";
import { HELP_FIELD_IDS, HELP_FIELD_INFO, type HelpArea, type HelpFieldId } from "./field-ids";
import type { FieldHelpEntry, FieldHelpId, FieldHelpReview, FieldHelpSource, FieldHelpView, LegacyFieldHelpId } from "./types";
import { ALL_FIELD_HELP_IDS, FIELD_HELP_IDS } from "./types";

/**
 * Server-only registry of the field help texts (AP22 EA-01.3, EA-09.1). Client code must not import this
 * file (see knowledge-client-bundle test); it reads /api/help/[id].
 *
 * Two kinds of entries:
 * - 32 researched help texts (Strang C, 01.12.2026), read through parseFieldHelpFile() from
 *   lib/help/content/hilfetexte-janazah.json (15 fields with a help block) and hilfetexte-krankheit.json (17 fields),
 *   which are verbatim copies of docs/qa/produktion-20261125/ap22-endabnahme-20261127/recherche/. Their ids are the
 *   form paths listed in field-ids.ts (HELP_FIELD_IDS). All unreviewed.
 * - three older entries (Welle 2 Teil A) that reuse existing texts word for word, still attached to three
 *   Ghusl/Kafan fields until the forms switch to the researched ids:
 *   the Ghusl/Kafan knowledge articles (lib/knowledge/ghusl-kafan.ts), the source "fiqh-ghusl-kafan"
 *   (lib/knowledge/sources.ts) and the neutral help topics (lib/content/help-topics.ts).
 */

const ghuslArticle = ghuslKafanArticles.find((a) => a.id === "gk-ghusl")!;
const fiqhSource = islamicSources["fiqh-ghusl-kafan"];

/** First sentences of the Ghusl article: what it says about the washing itself. */
const GHUSL_GUIDANCE = ghuslArticle.content.split(/(?<=\.)\s+/).slice(0, 2).join(" ");
const GHUSL_SOURCES: FieldHelpSource[] = [{ text: `${fiqhSource.title}: ${fiqhSource.reference}` }];
const CENTRE_ARTICLE = "p25-c-ghusl-kafan";
const HERKUNFT = "lib/knowledge/ghusl-kafan.ts (gk-ghusl), lib/knowledge/sources.ts (fiqh-ghusl-kafan), lib/content/help-topics.ts";

const LEGACY_ENTRIES: Record<LegacyFieldHelpId, FieldHelpEntry> = {
  "ghusl-waschung": {
    id: "ghusl-waschung",
    // Source check 01.12.2026 (hilfe-alt:ghusl-waschung:begriff); server only since the "?" help left the client bundle.
    begriff: "Ghusl ist die Waschung eines verstorbenen Menschen vor der Bestattung (vgl. Buḫārī 1253).",
    vorgabe: `${GHUSL_GUIDANCE} ${fiqhSource.translationDe ?? ""}`.trim(),
    auffassungen: fiqhSource.note,
    entscheidung: HELP_TOPICS.ghusl.enter,
    quellen: GHUSL_SOURCES,
    artikelSlug: CENTRE_ARTICLE,
    bereiche: ["islamisch"],
    unkritisch: [],
    pruefstatus: "ungeprueft",
    herkunft: HERKUNFT,
  },
  "ghusl-anwesende": {
    id: "ghusl-anwesende",
    begriff: HELP_TOPICS["ghusl-personen"].meaning,
    vorgabe: ghuslArticle.content,
    auffassungen: fiqhSource.note,
    entscheidung: HELP_TOPICS["ghusl-personen"].enter,
    quellen: GHUSL_SOURCES,
    artikelSlug: CENTRE_ARTICLE,
    bereiche: ["islamisch"],
    unkritisch: [],
    pruefstatus: "ungeprueft",
    herkunft: HERKUNFT,
  },
  "ghusl-wuerde": {
    id: "ghusl-wuerde",
    begriff: HELP_TOPICS.schamgrenzen.meaning,
    vorgabe: GHUSL_GUIDANCE,
    entscheidung: HELP_TOPICS.schamgrenzen.enter,
    quellen: GHUSL_SOURCES,
    artikelSlug: CENTRE_ARTICLE,
    bereiche: ["islamisch"],
    unkritisch: [],
    pruefstatus: "ungeprueft",
    herkunft: HERKUNFT,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Research files
// ---------------------------------------------------------------------------------------------------------------

const safeHref = (href: unknown): string | undefined =>
  typeof href === "string" && (/^https:\/\/[^\s]+$/.test(href) || /^\/[a-z0-9/_\-#.?=&]*$/i.test(href)) ? href : undefined;
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const strList = (v: unknown): string[] | undefined => {
  const list = Array.isArray(v) ? v.map(str).filter((x): x is string => Boolean(x)) : [];
  return list.length ? list : undefined;
};
const AREAS: HelpArea[] = ["islamisch", "medizinisch", "rechtlich"];

/** One raw item of a research file, before mapping. */
type RawItem = Record<string, unknown>;

/**
 * The three layouts the research uses:
 * - an array of entries, or { eintraege: [...] } (the format defined in Welle 2 Teil A),
 * - { felder: { "<field id>": { ..., hilfebaustein: {...} | null } } } (hilfetexte-janazah.json),
 * - { felder: [ { id, ... } ] } (hilfetexte-krankheit.json).
 * Fields whose help block is null (merged or dropped by the research) are listed in `skipped`, not in `errors`.
 */
function rawItems(raw: unknown): { items: RawItem[]; skipped: string[] } | null {
  if (Array.isArray(raw)) return { items: raw as RawItem[], skipped: [] };
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.eintraege)) return { items: r.eintraege as RawItem[], skipped: [] };
  if (Array.isArray(r.felder)) return { items: r.felder as RawItem[], skipped: [] };
  if (r.felder && typeof r.felder === "object") {
    const items: RawItem[] = [];
    const skipped: string[] = [];
    for (const [id, field] of Object.entries(r.felder as Record<string, unknown>)) {
      const block = field && typeof field === "object" ? (field as RawItem).hilfebaustein : undefined;
      if (block && typeof block === "object") items.push({ ...(block as RawItem), id });
      else skipped.push(id);
    }
    return { items, skipped };
  }
  return null;
}

function mapSource(q: unknown): FieldHelpSource[] {
  if (!q || typeof q !== "object") return [];
  const r = q as RawItem;
  const text = str(r.text) ?? str(r.stelle) ?? str(r.titel);
  if (!text) return [];
  const href = safeHref(r.href ?? r.link ?? r.url);
  const art = str(r.art);
  const bewertung = str(r.bewertung);
  const sinngemaess = str(r.deutsch_sinngemaess) ?? str(r.sinngemaess);
  return [{ text, ...(href ? { href } : {}), ...(art ? { art } : {}), ...(bewertung ? { bewertung } : {}), ...(sinngemaess ? { sinngemaess } : {}) }];
}

/** Article candidates in the order the research gives them: "artikelSlug", or "artikel" entries with slug or id. */
function articleCandidates(r: RawItem): string[] {
  const named = str(r.artikelSlug);
  const list = Array.isArray(r.artikel) ? r.artikel : [];
  const fromList = list.flatMap((a) => {
    if (typeof a === "string") return [a];
    if (!a || typeof a !== "object") return [];
    const x = a as RawItem;
    const slug = str(x.slug) ?? str(x.id);
    return slug ? [slug] : [];
  });
  return [...(named ? [named] : []), ...fromList];
}

/**
 * Medical and legal statements are never neutral; the review flags of the research ("pruefung") say where they are.
 * Without flags (Janazah file) the text is Islamic guidance.
 */
function areasOf(r: RawItem): HelpArea[] {
  const p = r.pruefung && typeof r.pruefung === "object" ? (r.pruefung as Record<string, unknown>) : null;
  if (!p) return ["islamisch"];
  return AREAS.filter((a) => p[a] === true);
}

export interface ParsedFieldHelpFile {
  entries: (FieldHelpEntry & { artikelKandidaten: string[] })[];
  errors: string[];
  skipped: string[];
}

/**
 * Reads a research file (see rawItems for the layouts). Unknown keys are ignored, links must be https or internal,
 * and the review status stays "ungeprueft" unless the entry says "geprueft" explicitly. Invalid entries are skipped
 * and reported. Term and "Was du entscheidest" count as neutral only where the entry has no religious, medical or legal
 * part (owner decision 01.12.2026: Islamic content only after the internal source check and an explicit release).
 */
export function parseFieldHelpFile(raw: unknown, herkunft: string): ParsedFieldHelpFile {
  const found = rawItems(raw);
  if (!found) return { entries: [], errors: ["Datei enthält keine Liste von Einträgen"], skipped: [] };
  const entries: ParsedFieldHelpFile["entries"] = [];
  const errors: string[] = [];
  found.items.forEach((item, i) => {
    if (!item || typeof item !== "object") return void errors.push(`Eintrag ${i + 1}: kein Objekt`);
    const r = item as RawItem;
    const id = str(r.id);
    const begriff = str(r.begriff);
    if (!id || !begriff) return void errors.push(`Eintrag ${i + 1}: id und begriff sind Pflicht`);
    const quellen = (Array.isArray(r.quellen) ? r.quellen : []).flatMap(mapSource);
    const pruefstatus: FieldHelpReview = r.pruefstatus === "geprueft" ? "geprueft" : "ungeprueft";
    const bereiche = areasOf(r);
    const artikelKandidaten = articleCandidates(r);
    entries.push({
      id,
      begriff,
      vorgabe: str(r.vorgabe) ?? str(r.islamischeVorgabe) ?? str(r.islamischeGrundlagen),
      auffassungen: str(r.auffassungen),
      spielraum: str(r.spielraum),
      entscheidung: str(r.entscheidung) ?? str(r.wasDuEntscheidest),
      fachauskunft: str(r.fachauskunft),
      beispiele: strList(r.beispiele),
      hinweis: str(r.hinweis),
      quellen,
      artikelSlug: artikelKandidaten[0],
      artikelKandidaten,
      bereiche,
      // Owner decision 01.12.2026: without release only parts free of any religious, medical or legal statement.
      unkritisch: bereiche.length ? [] : ["begriff", "entscheidung"],
      pruefstatus,
      herkunft,
    });
  });
  return { entries, errors, skipped: found.skipped };
}

const RESEARCH_FILES: [string, unknown][] = [
  ["recherche/hilfetexte-janazah.json", janazahResearch],
  ["recherche/hilfetexte-krankheit.json", krankheitResearch],
];

/**
 * The researched entries. The article link is the first candidate that is a knowledge-centre article (some candidates
 * name older slugs from lib/knowledge/patientenverfuegung.ts); without one the entry has no link. The areas come from
 * field-ids.ts, which adds what the research marks only in its text (legal deadlines in the specialist note of
 * janazah.noUnnecessaryDelay); which parts count as neutral stays as parsed (term and decision there are neutral).
 */
function loadResearch(): Record<HelpFieldId, FieldHelpEntry> {
  const out = {} as Record<HelpFieldId, FieldHelpEntry>;
  for (const [file, raw] of RESEARCH_FILES) {
    const { entries } = parseFieldHelpFile(raw, file);
    for (const { artikelKandidaten, ...e } of entries) {
      const info = HELP_FIELD_INFO[e.id as HelpFieldId];
      if (!info) continue;
      const bereiche = AREAS.filter((a) => e.bereiche.includes(a) || info.bereiche.includes(a));
      out[e.id as HelpFieldId] = {
        ...e,
        artikelSlug: artikelKandidaten.find((slug) => Boolean(getCentreArticle(slug))),
        bereiche,
        // Fable N2: neutral parts are decided after the areas are merged with field-ids.ts.
        unkritisch: bereiche.length ? [] : e.unkritisch,
      };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Opus source check (owner decision 01.12.2026, KORREKTURLISTE.md): corrections and withheld parts
// ---------------------------------------------------------------------------------------------------------------

/** Version of the help texts after the source check; a release names exactly this version. */
export const HELP_TEXT_VERSION = "qp-20261201";

type TextPart = "begriff" | "vorgabe" | "auffassungen" | "spielraum" | "entscheidung" | "fachauskunft" | "hinweis";
interface Overlay {
  replace?: Record<string, { old: string; new: string; opusIds: string[] }>;
  withheld?: { teil: string; until: string | null; opusIds: string[] }[];
  withheldParts?: { teil: string; text: string; until: string | null; opusIds: string[] }[];
  quellenAdd?: { text: string; href?: string }[];
  quellenWithheld?: { text: string; until?: string | null }[];
  status?: Record<string, string>;
}
const OVERLAY = sourceCheck as unknown as { felder: Record<string, Overlay>; alt: Record<string, Overlay> };

/**
 * Applies the corrections of the source check and removes what it withheld. The research files stay verbatim; this
 * overlay (lib/help/content/korrekturen-quellenpruefung-20261201.json) records every change with its Opus ids.
 * A correction applies only while the stored text still equals `old`. Withheld parts stay withheld unless the owner
 * question they wait for is resolved (RESOLVED_OWNER_QUESTIONS in full-articles/withheld.ts).
 */
export function applySourceCheck(entry: FieldHelpEntry, overlay: Overlay | undefined): FieldHelpEntry {
  if (!overlay) return { ...entry, version: HELP_TEXT_VERSION };
  const e: FieldHelpEntry = { ...entry, quellen: [...entry.quellen], zurueckgestellt: [] };
  const parts = e as unknown as Record<TextPart, string | undefined>;
  for (const [teil, r] of Object.entries(overlay.replace ?? {})) {
    if (parts[teil as TextPart] === r.old) parts[teil as TextPart] = r.new;
  }
  for (const w of overlay.withheldParts ?? []) {
    const text = parts[w.teil as TextPart];
    if (text && isActiveWithhold(w.until)) {
      parts[w.teil as TextPart] = text.split(w.text).join("").replace(/\s{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").trim() || undefined;
      e.zurueckgestellt!.push({ teil: w.teil, until: w.until ?? null, partial: true });
    }
  }
  for (const w of overlay.withheld ?? []) {
    if (!isActiveWithhold(w.until)) continue;
    if (w.teil === "begriff") e.begriff = "";
    else parts[w.teil as TextPart] = undefined;
    e.zurueckgestellt!.push({ teil: w.teil, until: w.until ?? null, partial: false });
  }
  const dropped = new Set((overlay.quellenWithheld ?? []).filter((q) => isActiveWithhold(q.until)).map((q) => q.text));
  e.quellen = [...e.quellen.filter((q) => !dropped.has(q.text)), ...(overlay.quellenAdd ?? []).map((q) => ({ text: q.text, ...(q.href ? { href: q.href } : {}) }))];
  e.version = HELP_TEXT_VERSION;
  return e;
}

/**
 * Fable N3: corrections or withheld parts of the overlay that no longer match their text (they would silently not
 * apply). Must be empty (test).
 */
export function sourceCheckIssues(): string[] {
  const issues: string[] = [];
  const check = (id: string, entry: FieldHelpEntry | undefined, o: Overlay | undefined) => {
    if (!entry || !o) return;
    const parts = entry as unknown as Record<string, string | undefined>;
    for (const [teil, r] of Object.entries(o.replace ?? {})) if (parts[teil] !== r.old && parts[teil] !== r.new) issues.push(`${id}.${teil}: Korrektur passt nicht mehr`);
    for (const w of o.withheldParts ?? []) {
      const base = o.replace?.[w.teil]?.new ?? parts[w.teil];
      if (base && !base.includes(w.text)) issues.push(`${id}.${w.teil}: zurückgestellter Teil nicht gefunden`);
    }
  };
  const research = loadResearch();
  for (const [id, o] of Object.entries(OVERLAY.felder)) check(id, research[id as HelpFieldId], o);
  for (const [id, o] of Object.entries(OVERLAY.alt)) if (id in LEGACY_ENTRIES) check(id, LEGACY_ENTRIES[id as LegacyFieldHelpId], o);
  return issues;
}

const RESEARCH_ENTRIES = Object.fromEntries(
  Object.entries(loadResearch()).map(([id, entry]) => [id, applySourceCheck(entry, OVERLAY.felder[id])]),
) as Record<HelpFieldId, FieldHelpEntry>;
const LEGACY = Object.fromEntries(
  Object.entries(LEGACY_ENTRIES).map(([id, entry]) => [id, applySourceCheck(entry, OVERLAY.alt[id])]),
) as Record<LegacyFieldHelpId, FieldHelpEntry>;

/** The entry's article, if the reader can open it: with the preview or once the article is editorially released. */
export function availableArticlesFor(entry: FieldHelpEntry, preview: boolean): ReadonlySet<string> {
  const article = entry.artikelSlug ? getCentreArticle(entry.artikelSlug) : undefined;
  return new Set(article && (preview || isEditoriallyReleased(article)) ? [article.id] : []);
}

/** True when the owner released this help text in this version after both checks (release list). */
export function isHelpReleased(entry: FieldHelpEntry): boolean {
  return isReleased("hilfetext", entry.id, entry.version ?? "", helpContentHash(entry));
}

/** Content hash of a help text as delivered in full; a release for other content is void (Fable H2). */
export function helpContentHash(entry: FieldHelpEntry): string {
  const { id, begriff, vorgabe, auffassungen, spielraum, entscheidung, fachauskunft, beispiele, hinweis, quellen, version } = entry;
  return contentHash({ id, begriff, vorgabe, auffassungen, spielraum, entscheidung, fachauskunft, beispiele, hinweis, quellen, version });
}

export function getFieldHelp(id: FieldHelpId): FieldHelpEntry {
  return (LEGACY as Record<string, FieldHelpEntry>)[id] ?? RESEARCH_ENTRIES[id as HelpFieldId];
}

/** The three older entries (Welle 2 Teil A). */
export function allFieldHelp(): FieldHelpEntry[] {
  return FIELD_HELP_IDS.map((id) => LEGACY[id]);
}

/** The 32 researched entries, in the order of HELP_FIELD_IDS. */
export function allResearchFieldHelp(): FieldHelpEntry[] {
  return HELP_FIELD_IDS.map((id) => RESEARCH_ENTRIES[id]);
}

/** Every entry the module answers. */
export function allFieldHelpEntries(): FieldHelpEntry[] {
  return ALL_FIELD_HELP_IDS.map(getFieldHelp);
}

/**
 * Fable 1-M3 / Strang C M6: subject areas of each part from its own wording (lib/release/content-areas.ts, word
 * boundaries), for every part including "vorgabe" and "auffassungen"; Islam where a part is from the Islamic sources.
 */
export function partAreas(entry: FieldHelpEntry): NonNullable<FieldHelpView["teilBereiche"]> {
  const out: NonNullable<FieldHelpView["teilBereiche"]> = {};
  const parts = ["begriff", "vorgabe", "auffassungen", "spielraum", "entscheidung", "fachauskunft", "hinweis"] as const;
  const areasOf = (text: string, islamic: boolean): HelpArea[] => {
    const found = detectAreas(text);
    return [
      ...(islamic || (!found.length && entry.bereiche.includes("islamisch")) ? (["islamisch"] as HelpArea[]) : []),
      ...(found.includes("medizin") ? (["medizinisch"] as HelpArea[]) : []),
      ...(found.includes("recht") ? (["rechtlich"] as HelpArea[]) : []),
    ];
  };
  for (const p of parts) {
    const text = (entry as unknown as Record<string, string | undefined>)[p];
    if (!text) continue;
    const areas = areasOf(text, p === "vorgabe" || p === "auffassungen");
    if (areas.length) out[p] = areas;
  }
  if (entry.beispiele?.length) out.beispiele = areasOf(entry.beispiele.join(" "), false);
  if (entry.quellen.length) out.quellen = areasOf(entry.quellen.map((q) => `${q.text} ${q.art ?? ""}`).join(" "), false);
  return out;
}

/**
 * What may leave the server. Religious, medical and legal parts, examples and sources only when reviewed or in the
 * preview (staging behind password, local development); otherwise only the parts the entry marks as neutral.
 * The article link only when the article is reachable.
 */
export function toFieldHelpView(entry: FieldHelpEntry, options: { preview: boolean; availableArticles: ReadonlySet<string> }): FieldHelpView {
  // Owner decision 01.12.2026: a specialist review, the editorial release after the source checks, or the preview.
  // Fable Strang C M2: only the release list releases (never a "geprueft" flag in a research file), or the preview.
  const full = isHelpReleased(entry) || options.preview;
  const artikelHref = entry.artikelSlug && options.availableArticles.has(entry.artikelSlug) ? `/wissen/zentrum/artikel/${entry.artikelSlug}` : undefined;
  const show = (part: "begriff" | "entscheidung") => full || entry.unkritisch.includes(part);
  return {
    id: entry.id,
    ...(show("begriff") ? { begriff: entry.begriff } : {}),
    ...(show("entscheidung") && entry.entscheidung ? { entscheidung: entry.entscheidung } : {}),
    bereiche: entry.bereiche,
    ...(full ? { teilBereiche: partAreas(entry) } : {}),
    pruefstatus: entry.pruefstatus,
    restricted: !full,
    quellen: full ? entry.quellen : [],
    ...(full
      ? { vorgabe: entry.vorgabe, auffassungen: entry.auffassungen, spielraum: entry.spielraum, fachauskunft: entry.fachauskunft, beispiele: entry.beispiele, hinweis: entry.hinweis }
      : {}),
    ...(artikelHref ? { artikelHref } : {}),
  };
}
