import type { FatwaSource, FullArticle, HadithSource } from "./index";

/**
 * Owner decision 01.12.2026, K-Q1 (H1–H7) and K-Q3 (F1–F7): rules every delivered source must meet. Server only.
 *
 * H: a hadith outside Ṣaḥīḥ al-Buḫārī and Ṣaḥīḥ Muslim is used only with a documented ṣaḥīḥ grading by a named
 * scholar, and not when another recorded grading differs (ḥasan, ḍaʿīf …). "ḥasan ṣaḥīḥ" alone does not count.
 * F: a school handbook or fatwa is only reported as an explicitly attributed view, with work, author and place;
 * K-Q4: named scholars and bodies only from the original or their official digital source, never IslamQA/Islamweb.
 */
const SAHIHAYN = new Set(["bukhari", "muslim"]);
const norm = (g: string) => g.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function hadithRuleViolations(h: HadithSource): string[] {
  if (SAHIHAYN.has(h.collection)) return [];
  const issues: string[] = [];
  const grades = (h.grading ?? []).filter((g) => g.by?.trim() && g.grade?.trim());
  const sahih = grades.filter((g) => norm(g.grade) === "sahih");
  if (!sahih.length) issues.push(`${h.ref}: keine dokumentierte ṣaḥīḥ-Einstufung durch einen benannten Gelehrten (H1/H2)`);
  const differing = grades.filter((g) => norm(g.grade) !== "sahih");
  if (differing.length) issues.push(`${h.ref}: abweichende Einstufung ${differing.map((g) => `${g.by}: ${g.grade}`).join(", ")} (H4/H5)`);
  if (!h.number?.trim()) issues.push(`${h.ref}: Nummer fehlt (H3)`);
  return issues;
}

/** K-Q4: portals that may lead to a fatwa but are never evidence on their own. */
export const NOT_EVIDENCE_HOSTS = /(^|\.)(islamqa\.info|islamqa\.org|islamweb\.net)$/i;

export function fatwaRuleViolations(f: FatwaSource): string[] {
  const issues: string[] = [];
  for (const k of ["author", "work", "locator"] as const) if (!f[k]?.trim()) issues.push(`${f.ref}: ${k} fehlt (F1)`);
  let host = "";
  try {
    host = new URL(f.url).hostname;
  } catch {
    issues.push(`${f.ref}: kein gültiger Link`);
  }
  if (NOT_EVIDENCE_HOSTS.test(host)) issues.push(`${f.ref}: IslamQA/Islamweb ist kein Beleg (K-Q4); Original oder offizielle Quelle des Gelehrten/Gremiums nennen`);
  return issues;
}

/** Rule violations among the sources an article delivers (call it on the delivered form, withheld removed). */
export function deliveredSourceViolations(a: FullArticle): string[] {
  return [...a.sources.hadith.flatMap(hadithRuleViolations), ...(a.sources.fatwa ?? []).flatMap(fatwaRuleViolations)];
}
