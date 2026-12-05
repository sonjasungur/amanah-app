import type { FullArticle, Paragraph, WithheldMark } from "./index";

/**
 * Owner decision 01.12.2026 (source check, KORREKTURLISTE.md): withheld statements stay in the data and are never
 * delivered. Server only, like the articles.
 *
 * Owner questions a withhold may wait for. K-Q1 (hadith outside Buḫārī/Muslim) and K-Q3 (school handbooks and fatwa
 * bodies) were decided on 01.12.2026 and the source check's addendum (KORREKTURLISTE-NACHTRAG-KQ1-KQ3.md) is applied:
 * what it confirmed is released explicitly, what it keeps withheld is re-marked (null or "K-Q4"), so no mark waits for
 * K-Q1/K-Q3 any more (test). K-Q4 (single scholars' fatwas, al-Laǧna ad-Dāʾima; IslamQA/Islamweb never) was decided
 * too, but its re-check (KORREKTURLISTE-NACHTRAG-KQ4.md) is pending: add "K-Q4" here only together with that addendum.
 */
export const RESOLVED_OWNER_QUESTIONS: ReadonlySet<string> = new Set<string>(["K-Q1", "K-Q3"]);

/** A withhold is active unless every owner question it waits for is resolved. Without a question it always is. */
export function isActiveWithhold(until: string | null | undefined): boolean {
  if (!until) return true;
  return !until.split("/").every((q) => RESOLVED_OWNER_QUESTIONS.has(q.trim()));
}

function isWithheld(m: WithheldMark | undefined): boolean {
  return Boolean(m?.withheld && isActiveWithhold(m.withheldUntil));
}

/** Cuts the withheld parts out of a text and tidies the spaces left behind. */
export function withoutParts(text: string, m: WithheldMark | undefined): string {
  const parts = (m?.withheldParts ?? []).filter((p) => isActiveWithhold(p.until));
  if (!parts.length) return text;
  let out = text;
  for (const p of parts) out = out.split(p.text).join("");
  return out
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

/**
 * A ref whose number (e.g. 2307 in TI2307, 34511 in F-islamqa-34511) occurs in a withheld part but no longer in the
 * delivered text is not cited any more, so its source must not come back through the source list.
 */
function citedOnlyInWithheldPart(ref: string, m: WithheldMark, delivered: string): boolean {
  const token = (ref.match(/\d+/g) ?? []).sort((x, y) => y.length - x.length)[0];
  if (!token || token.length < 3) return false;
  const inPart = (m.withheldParts ?? []).some((p) => isActiveWithhold(p.until) && p.text.includes(token));
  return inPart && !delivered.includes(token);
}

/** Delivered objects carry no withheld marks (they would repeat the withheld text). */
function stripMarks<T extends WithheldMark>(x: T): T {
  const { withheld, withheldUntil, withheldReason, withheldParts, ...rest } = x;
  void withheld;
  void withheldUntil;
  void withheldReason;
  void withheldParts;
  return rest as T;
}

const deliverText = (text: string | undefined, m: WithheldMark | undefined): string | undefined => {
  if (text === undefined) return undefined;
  if (isWithheld(m)) return "";
  return withoutParts(text, m);
};

const COLLECTIONS_WITHOUT_GRADING_NEED = new Set(["bukhari", "muslim"]);

/**
 * The article as it may be delivered: withheld paragraphs, FAQ entries and fields removed, withheld parts cut out.
 * Hadith outside Buḫārī/Muslim and fatwa/scholar sources that no delivered paragraph or FAQ entry cites any more are
 * removed from the source list too, so a withheld statement does not come back through its source.
 */
export function withoutWithheld(a: FullArticle): FullArticle {
  const wf = a.withheldFields ?? {};
  const sections = a.sections
    .map((s) => ({
      ...s,
      paragraphs: s.paragraphs
        .filter((p) => !isWithheld(p))
        .map((p): Paragraph => {
          const text = withoutParts(p.text, p);
          const keep = (r: string) => !citedOnlyInWithheldPart(r, p, text);
          return stripMarks({ ...p, text, ...(p.refs ? { refs: p.refs.filter(keep) } : {}), ...(p.seeAlso ? { seeAlso: p.seeAlso.filter(keep) } : {}) });
        })
        .filter((p) => p.text.trim() !== ""),
    }))
    .filter((s) => s.paragraphs.length > 0);
  const faq = a.faq
    ?.map((f, i) => ({ f, i }))
    .filter(({ f }) => !isWithheld(f))
    .map(({ f, i }) => ({
      ...stripMarks(f),
      question: deliverText(f.question, wf[`faq.${i}.question`]) ?? f.question,
      answer: deliverText(f.answer, wf[`faq.${i}.answer`]) ?? f.answer,
    }))
    .filter((f) => f.question.trim() !== "" && f.answer.trim() !== "");
  const topics = a.topics?.map((t, i) => ({
    ...t,
    withoutRegulation: deliverText(t.withoutRegulation, wf[`topic.${i}.withoutRegulation`]) ?? t.withoutRegulation,
    nextStep: deliverText(t.nextStep, wf[`topic.${i}.nextStep`]) ?? t.nextStep,
  }));
  // Source check v3: withheld source cards are never delivered, and no delivered text points to them.
  const withheldRefs = new Set(
    Object.values(a.sources).flatMap((list) => (list ?? []).filter((s) => isWithheld(s as WithheldMark)).map((s) => s.ref)),
  );
  const dropRefs = (refs?: string[]) => refs?.filter((r) => !withheldRefs.has(r));
  for (const s of sections) for (const p of s.paragraphs) {
    if (p.refs) p.refs = dropRefs(p.refs);
    if (p.seeAlso) p.seeAlso = dropRefs(p.seeAlso);
  }
  for (const f of faq ?? []) f.refs = dropRefs(f.refs) ?? [];
  const cited = new Set([
    ...sections.flatMap((s) => s.paragraphs.flatMap((p) => [...(p.refs ?? []), ...(p.seeAlso ?? [])])),
    ...(faq ?? []).flatMap((f) => f.refs),
  ]);
  const visibleSources = Object.fromEntries(
    Object.entries(a.sources).map(([k, list]) => [k, (list ?? []).filter((s) => !withheldRefs.has(s.ref)).map((s) => stripMarks(s as WithheldMark & typeof s))]),
  ) as FullArticle["sources"];
  const sources = {
    ...visibleSources,
    hadith: visibleSources.hadith.filter((h) => COLLECTIONS_WITHOUT_GRADING_NEED.has(h.collection) || cited.has(h.ref)),
    ...(visibleSources.fatwa ? { fatwa: visibleSources.fatwa.filter((f) => cited.has(f.ref)) } : {}),
  };
  return {
    ...a,
    sections,
    sources,
    summary: deliverText(a.summary, wf.summary) ?? a.summary,
    differingOpinions: deliverText(a.differingOpinions, wf.differingOpinions) ?? a.differingOpinions,
    ...(a.leadAnswer !== undefined ? { leadAnswer: deliverText(a.leadAnswer, wf.leadAnswer) } : {}),
    ...(a.nextStep !== undefined ? { nextStep: deliverText(a.nextStep, wf.nextStep) } : {}),
    ...(faq ? { faq } : {}),
    ...(topics ? { topics } : {}),
    withheldFields: {},
    // Source check v3 (319 open questions: ENTFERNEN): editorial questions are never delivered, not even in the preview.
    openQuestions: [],
  };
}

/** Number of withheld statements (paragraphs, FAQ entries, fields and parts) in a stored article, for the editors. */
export function countWithheld(a: FullArticle): { total: number; waitingForOwner: number } {
  const marks: WithheldMark[] = [...a.sections.flatMap((s) => s.paragraphs), ...(a.faq ?? []), ...Object.values(a.withheldFields ?? {})];
  let total = 0;
  let waitingForOwner = 0;
  for (const m of marks) {
    if (isWithheld(m)) {
      total += 1;
      if (m.withheldUntil) waitingForOwner += 1;
    }
    for (const p of m.withheldParts ?? []) {
      if (isActiveWithhold(p.until)) {
        total += 1;
        if (p.until) waitingForOwner += 1;
      }
    }
  }
  return { total, waitingForOwner };
}
