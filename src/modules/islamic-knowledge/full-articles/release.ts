import { createHash } from "node:crypto";
import releaseList from "@/lib/release/islamische-inhalte.json";
import type { FullArticle } from "./index";

/**
 * Owner decision 01.12.2026, hardened after the independent check (PRUEFUNG-FABLE-QUELLEN-1.md, H2).
 *
 * Islamic content that passed the internal source check (Opus) and the independent check (Fable) is released per
 * article and, inside it, per statement. Default: nothing is delivered. The list lives in
 * src/lib/release/islamische-inhalte.json (inside src: docs/ is not part of the server image). Agents prepare entries
 * with `aktiv: false`; only the owner sets `aktiv: true` (production switch: docs/release/freigaben.json,
 * "religion-redaktionell", checked by scripts/validate-release.mjs).
 *
 * A release is bound to the delivered content, not only to the version: `hash` is the content hash of the whole
 * delivered article (withheld statements removed), and `teile` maps every released statement id to its own hash.
 * Statement ids (see statementsOf): "summary", "leadAnswer", "nextStep", "readerQuestion", "differingOpinions",
 * "p:<section>.<paragraph>", "faq:<i>", "topic:<i>", "quelle:<ref>". Editorial open questions are never public.
 *
 * Hard limits no release lifts (inheritance calculator area, acceptance matrix 19a–19e): articles on the sub-topic
 * "rechenbeispiele", every statement on CALCULATION_BLOCKLIST (Opus/Fable, any paragraph kind) and every text that
 * works out shares in money (pattern), whatever its kind.
 */
export type ReleaseKind = "artikel" | "hilfetext" | "seite";
export interface ReleaseEntry {
  id: string;
  art: ReleaseKind;
  version: string | number;
  /** Content hash of what is delivered; a release for other content is void. */
  hash?: string | null;
  /** Released statements of an article with their own content hash. */
  teile?: Record<string, string> | null;
  pruefung: "ausstehend" | "redaktionell_quellengeprueft";
  opusBericht: string | null;
  fableBericht: string | null;
  datum: string | null;
  aktiv: boolean;
}

export const RELEASE_ENTRIES: readonly ReleaseEntry[] = (releaseList as unknown as { inhalte: ReleaseEntry[] }).inhalte;

export const BLOCKED_SUBTOPICS: ReadonlySet<string> = new Set(["rechenbeispiele"]);
/**
 * Coordination decision 01.12.2026 (source check v3, M8): the general comparison Islam/BGB is legal content for the
 * law firm's review; the whole article is never released until that review.
 */
export const BLOCKED_ARTICLES: ReadonlySet<string> = new Set(["p25-e-erbrecht-vergleich"]);

/**
 * Statements with worked-out shares (Opus KORREKTURLISTE, reason 19a–19e; confirmed by Fable H2), by article and the
 * start of the stored text, so the block holds whatever the paragraph kind or position.
 */
export const CALCULATION_BLOCKLIST: readonly { articleId: string; start: string }[] = [
  { articleId: "p25-a-erbverse", start: "Wenn die Summe nicht aufgeht" },
  { articleId: "p25-a-erbverse", start: "Die folgenden drei Beispiele sind Lernbeispiele" },
  { articleId: "p25-a-erbverse", start: "Beispiel 1 – Ehefrau, ein Sohn, eine Tochter" },
  { articleId: "p25-a-erbverse", start: "Beispiel 2 – eine Tochter, Mutter und Vater" },
  { articleId: "p25-a-erbverse", start: "Beispiel 3 – Ehemann, Mutter und Vater" },
  { articleId: "p27-a-gesetzliche-erbfolge", start: "Komplexere Fälle verlangen eine fachliche Berechnung" },
  { articleId: "p27-a-gesetzliche-erbfolge", start: "Für alle Beispiele gilt: Lernbeispiele" },
  { articleId: "p27-a-gesetzliche-erbfolge", start: "Islamische Anteile" },
  { articleId: "p25-e-testament-form-international", start: "Islamische Rechnung" },
  { articleId: "p25-e-testament-form-international", start: "Pflichtteilsprüfung" },
  { articleId: "p25-a-wasiyya", start: "Islamisch betrachtet: Das Drittel für Moschee" },
  { articleId: "p25-a-wasiyya", start: "Das Vermächtnis an Amina" },
  { articleId: "p27-einstieg", start: "Das deutsche Recht wendet die islamischen Anteile nicht von selbst an" },
  { articleId: "p27-einstieg", start: "Zum Vergleich" },
];

/** Any text that works out a share in money ("1/8 = 30.000 Euro") or a share fraction calculation. */
const CALCULATION_PATTERN = /\d+\s*\/\s*\d+\s*(=|·|x|×)\s*[\d.]+\s*(Euro|€)|\d+\s*\/\s*\d+\s*\+\s*\d+\s*\/\s*\d+/;

export function isCalculationStatement(articleId: string, text: string): boolean {
  return CALCULATION_BLOCKLIST.some((b) => b.articleId === articleId && text.startsWith(b.start)) || CALCULATION_PATTERN.test(text);
}

export function contentHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

/** Every deliverable statement of an article (already without withheld statements), with its id. */
export function statementsOf(a: FullArticle): { id: string; value: unknown }[] {
  const out: { id: string; value: unknown }[] = [];
  for (const k of ["readerQuestion", "summary", "leadAnswer", "nextStep", "differingOpinions"] as const) if (a[k]) out.push({ id: k, value: a[k] });
  a.sections.forEach((s, i) => s.paragraphs.forEach((p, j) => out.push({ id: `p:${i}.${j}`, value: { kind: p.kind, text: p.text, refs: p.refs ?? [] } })));
  (a.faq ?? []).forEach((f, i) => out.push({ id: `faq:${i}`, value: { q: f.question, a: f.answer, refs: f.refs } }));
  (a.topics ?? []).forEach((t, i) => out.push({ id: `topic:${i}`, value: t }));
  for (const list of Object.values(a.sources)) for (const s of list ?? []) out.push({ id: `quelle:${s.ref}`, value: s });
  return out;
}

/** Hash of the whole delivered article: what a release entry's `hash` must equal. */
export function articleContentHash(a: FullArticle): string {
  return contentHash({ id: a.id, version: a.version, title: a.title, statements: statementsOf(a) });
}

function activeEntry(art: ReleaseKind, id: string, version: string | number, entries: readonly ReleaseEntry[]): ReleaseEntry | undefined {
  const r = entries.find((x) => x.art === art && x.id === id);
  const ok =
    r &&
    r.aktiv === true &&
    r.pruefung === "redaktionell_quellengeprueft" &&
    String(r.version) === String(version) &&
    r.opusBericht?.trim() &&
    r.fableBericht?.trim() &&
    r.datum?.trim();
  return ok ? r : undefined;
}

/** True only for an active entry for exactly this version and content, after both checks, with both reports named. */
export function isReleased(art: ReleaseKind, id: string, version: string | number, hash: string, entries: readonly ReleaseEntry[] = RELEASE_ENTRIES): boolean {
  const r = activeEntry(art, id, version, entries);
  return Boolean(r && r.hash === hash);
}

export function isEditoriallyReleased(a: FullArticle, entries: readonly ReleaseEntry[] = RELEASE_ENTRIES): boolean {
  if (BLOCKED_ARTICLES.has(a.id) || a.subtopicIds.some((s) => BLOCKED_SUBTOPICS.has(s))) return false;
  return isReleased("artikel", a.id, a.version, articleContentHash(a), entries);
}

/**
 * The public form of a released article: only statements the release names with an unchanged hash, never a
 * calculation, never the editors' open questions. Without a valid release: nothing.
 */
export function publicArticle(a: FullArticle, entries: readonly ReleaseEntry[] = RELEASE_ENTRIES): FullArticle {
  const r = isEditoriallyReleased(a, entries) ? activeEntry("artikel", a.id, a.version, entries) : undefined;
  const teile = r?.teile ?? {};
  const byId = new Map(statementsOf(a).map((s) => [s.id, s.value]));
  const released = (id: string) => byId.has(id) && teile[id] === contentHash(byId.get(id));
  const field = (k: "summary" | "leadAnswer" | "nextStep" | "readerQuestion" | "differingOpinions") =>
    released(k) && !isCalculationStatement(a.id, String(a[k] ?? "")) ? a[k] : k === "summary" || k === "differingOpinions" ? "" : undefined;
  return {
    ...a,
    summary: field("summary") as string,
    differingOpinions: field("differingOpinions") as string,
    leadAnswer: field("leadAnswer") as string | undefined,
    nextStep: field("nextStep") as string | undefined,
    readerQuestion: field("readerQuestion") as string | undefined,
    openQuestions: [],
    sections: a.sections
      .map((s, i) => ({ ...s, paragraphs: s.paragraphs.filter((p, j) => released(`p:${i}.${j}`) && !p.blocked19 && !isCalculationStatement(a.id, p.text)) }))
      .filter((s) => s.paragraphs.length > 0),
    faq: (a.faq ?? []).filter((f, i) => released(`faq:${i}`) && !isCalculationStatement(a.id, f.answer)),
    topics: (a.topics ?? []).filter((t, i) => released(`topic:${i}`) && !isCalculationStatement(a.id, `${t.withoutRegulation} ${t.nextStep}`)),
    sources: Object.fromEntries(Object.entries(a.sources).map(([k, list]) => [k, (list ?? []).filter((s) => released(`quelle:${s.ref}`))])) as FullArticle["sources"],
  };
}
