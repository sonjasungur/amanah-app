import type { FullArticle, ParagraphKind } from "./index";
import sperren from "@/lib/release/sperren.json";
import { FACHGEBIETE, RELEASE_ENTRIES, activeEntry, contentHash, isReleased, type Fachgebiet, type ReleaseEntry } from "@/lib/release/release-list";

export { RELEASE_ENTRIES, contentHash, isReleased, type ReleaseEntry, type ReleaseKind } from "@/lib/release/release-list";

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
export const BLOCKED_SUBTOPICS: ReadonlySet<string> = new Set(sperren.unterthemen);
/** Fable Strang C H2: worked cases are blocked by kind as well, whatever their wording. */
export const BLOCKED_PUBLIC_KINDS: ReadonlySet<ParagraphKind> = new Set(sperren.absatzarten as ParagraphKind[]);
/**
 * Coordination decision 01.12.2026 (source check v3, M8): the general comparison Islam/BGB is legal content for the
 * law firm's review; the whole article is never released until that review.
 */
export const BLOCKED_ARTICLES: ReadonlySet<string> = new Set(sperren.artikel);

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
/** Fable H2: any money amount together with a share, an heir's portion or a compulsory portion. */
const MONEY = /\d[\d.,]*\s*(Euro|€)/;
const SHARE = /\d+\s*\/\s*\d+|\b(Anteil\w*|Pflichtteil\w*|Erbteil\w*|erben|erbt|erhält|erhalten|je)\b/i;

export function isCalculationStatement(articleId: string, text: string): boolean {
  return (
    CALCULATION_BLOCKLIST.some((b) => b.articleId === articleId && text.startsWith(b.start)) ||
    CALCULATION_PATTERN.test(text) ||
    (MONEY.test(text) && SHARE.test(text))
  );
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

/**
 * Hash of the whole delivered article (Fable M3): every field, so headings, cross references, related articles, FAQ
 * topics, rubric, reviews and sub-topics cannot change after a release without voiding it.
 */
export function articleContentHash(a: FullArticle): string {
  return contentHash(a);
}

/** Fable N8: an article that no release can open (blocked article or sub-topic). */
export function isHardBlocked(a: FullArticle): boolean {
  return BLOCKED_ARTICLES.has(a.id) || a.subtopicIds.some((s) => BLOCKED_SUBTOPICS.has(s));
}

export function isEditoriallyReleased(
  a: FullArticle,
  entries: readonly ReleaseEntry[] = RELEASE_ENTRIES,
  areas: Readonly<Record<Fachgebiet, boolean>> = FACHGEBIETE,
): boolean {
  if (BLOCKED_ARTICLES.has(a.id) || a.subtopicIds.some((s) => BLOCKED_SUBTOPICS.has(s))) return false;
  return isReleased("artikel", a.id, a.version, articleContentHash(a), entries, areas);
}

/**
 * The public form of a released article: only statements the release names with an unchanged hash, never a
 * calculation, never the editors' open questions. Without a valid release: nothing.
 */
export function publicArticle(
  a: FullArticle,
  entries: readonly ReleaseEntry[] = RELEASE_ENTRIES,
  areas: Readonly<Record<Fachgebiet, boolean>> = FACHGEBIETE,
): FullArticle {
  const r = isEditoriallyReleased(a, entries, areas) ? activeEntry("artikel", a.id, a.version, entries) : undefined;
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
      .map((s, i) => ({ ...s, paragraphs: s.paragraphs.filter((p, j) => released(`p:${i}.${j}`) && !p.blocked19 && !BLOCKED_PUBLIC_KINDS.has(p.kind) && !isCalculationStatement(a.id, p.text)) }))
      .filter((s) => s.paragraphs.length > 0),
    faq: (a.faq ?? []).filter((f, i) => released(`faq:${i}`) && !isCalculationStatement(a.id, f.answer)),
    topics: (a.topics ?? []).filter((t, i) => released(`topic:${i}`) && !isCalculationStatement(a.id, `${t.withoutRegulation} ${t.nextStep}`)),
    sources: Object.fromEntries(Object.entries(a.sources).map(([k, list]) => [k, (list ?? []).filter((s) => released(`quelle:${s.ref}`))])) as FullArticle["sources"],
  };
}
