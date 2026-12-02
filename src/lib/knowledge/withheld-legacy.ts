/**
 * Owner decision 01.12.2026, Opus source check (KORREKTURLISTE.md): the older stock is withheld as a whole. None of it
 * was delivered before (unpublished catalog, unreviewed topic pages, entries without review); this list makes the
 * withhold explicit, so a later review or status change cannot bring a statement back without a source check.
 * Client-safe (ids only).
 */
export const WITHHELD_LEGACY = {
  /** KNOWLEDGE_CATALOG (44 entries). */
  altkatalog: [
    "ik-janazah-what", "ik-janazah-hasten", "ik-janazah-ghusl", "ik-janazah-kafan", "ik-janazah-prayer", "ik-janazah-germany",
    "ik-gk-ghusl", "ik-gk-kafan",
    "ik-barzakh-what", "ik-barzakh-benefit", "ik-barzakh-sadaqa", "ik-barzakh-debts", "ik-barzakh-forgiveness", "ik-barzakh-family",
    "ik-erbe-amanah", "ik-erbe-faraid", "ik-erbe-wasiyyah", "ik-erbe-deutschland",
    "ik-sj-what", "ik-sj-examples", "ik-sj-foerderkreis",
    "ik-kultur-ueberfuehrung", "ik-kultur-7-40-52", "ik-kultur-traueressen", "ik-kultur-quran-geld", "ik-kultur-lautes-klagen",
    "ik-kultur-frauen-janazah", "ik-kultur-verstorbener-sehen", "ik-kultur-wer-wascht", "ik-kultur-grabschmuck", "ik-kultur-familie-belasten",
    "ik-page-testament-erbe-intro", "ik-page-barzakh-intro", "ik-page-sadaqa-jariya-intro",
    "ik-start-01-faraid-grundlagen", "ik-start-02-quran-verse", "ik-start-03-rechenbeispiele", "ik-start-04-wasiyya", "ik-start-05-schulden",
    "ik-start-06-nach-dem-tod", "ik-start-07-ghusl", "ik-start-08-kafan-janazah", "ik-start-09-bestattung-deutschland", "ik-start-10-sadaqa-jariya",
  ],
  /** lib/knowledge/wissen-topics.ts (14 old topic pages). */
  wissenTopics: ["w-janazah", "w-ghusl", "w-bestattung", "w-pv", "w-vollmacht", "w-betreuung", "w-testament", "w-schulden", "w-digital", "w-sadaqa", "w-familie", "w-notfall", "w-barzakh", "w-akhira"],
  /** lib/knowledge/entries.ts (not production-safe anyway: needs_review). */
  entries: ["kb-janazah-begriffe", "kb-ghusl-kafan", "kb-sadaqa-jariya", "kb-janazah-deutschland"],
  /** lib/knowledge/patientenverfuegung.ts (no route delivers them). */
  altartikel: ["pv-muslim", "pv-religious"],
  /**
   * lib/knowledge/sources.ts: the vague "Klassische Fiqh-Literatur" sources, and hadith-graves-visit, whose correction
   * (main evidence Muslim 977a instead of at-Tirmiḏī 1054) needs the Muslim wording first – open, see report.
   */
  quellen: ["fiqh-ghusl-kafan", "fiqh-janazah-basics", "hadith-graves-visit"],
} as const;

const ALL = new Set<string>(Object.values(WITHHELD_LEGACY).flat());

export function isWithheldLegacy(id: string): boolean {
  return ALL.has(id);
}
