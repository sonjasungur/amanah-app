import { KNOWLEDGE_CATALOG } from "./catalog";
import { FULL_ARTICLES, type FullArticle } from "./full-articles";
import type { KnowledgeArticleRecord } from "./types";
import { visibleCentreArticle } from "./full-articles/access";

/**
 * AP22 EA-05.7: the knowledge centre (33 articles) is the one stock. The older catalog (KNOWLEDGE_CATALOG, 44 entries:
 * old articles, culture filter cards, page texts and start drafts) is an archive: it is no longer counted as stock,
 * and an entry with a successor is no longer delivered on its own (getPublishedArticles leaves it out; its old route
 * leads to the successor, only with the preview switch). Server only.
 *
 * Why an entry is archived:
 * - "ersetzt": a centre article names it in `replacesExisting` (from the research data),
 * - "dublette": it says the same as another archived entry and goes to that entry's successor,
 * - "zugeordnet": the editors assign it to the centre article that covers the topic (proposal, owner to confirm),
 * - "offen": no centre article covers it yet; the owner decides whether it is taken over or dropped.
 * Duplicates are resolved by the successor: all entries on one topic lead to one article.
 */
export type ArchiveReason = "ersetzt" | "dublette" | "zugeordnet" | "offen";

export const ARCHIVE_REASON_LABELS: Record<ArchiveReason, string> = {
  ersetzt: "Ersetzt durch",
  dublette: "Dublette, zusammengeführt in",
  zugeordnet: "Zugeordnet zu (Vorschlag der Redaktion, Bestätigung offen)",
  offen: "Ohne Nachfolger – Entscheidung offen",
};

/**
 * Editorial assignments for entries no `replacesExisting` names. Only where a centre article plainly covers the
 * question (heading or FAQ of the article); everything else stays "offen". Texts of the articles are not changed.
 */
const EDITORIAL_ASSIGNMENTS: Record<string, { successor: string; duplicateOf?: string; note: string }> = {
  "ik-page-sadaqa-jariya-intro": {
    successor: "p25-f-sadaqa-jariya-wissen",
    duplicateOf: "ik-sj-what",
    note: "Seitentext zum selben Unterthema wie „Sadaqa Jariya“ (ik-sj-what).",
  },
  "ik-start-10-sadaqa-jariya": {
    successor: "p25-f-sadaqa-jariya-wissen",
    duplicateOf: "ik-sj-what",
    note: "Startentwurf zum selben Unterthema wie „Sadaqa Jariya“ (ik-sj-what).",
  },
  "ik-start-03-rechenbeispiele": {
    successor: "p25-a-erbverse",
    note: "Der Beitrag enthält den Abschnitt „Lernbeispiele mit Rechenschritten“.",
  },
  "ik-sj-foerderkreis": {
    successor: "p25-d-testament-wasiyya",
    note: "Der Beitrag enthält den Abschnitt „Wohltätige Vermächtnisse und Sadaqa Jāriya“.",
  },
  "ik-kultur-wer-wascht": {
    successor: "p25-c-ghusl-kafan",
    note: "Der Beitrag behandelt, wer waschen darf; dazu die Frage im Beitrag „Häufige Fragen zu Janāza und Bestattung“.",
  },
  "ik-kultur-frauen-janazah": {
    successor: "p26-c-faq",
    note: "Die häufigen Fragen enthalten die Frage zur Teilnahme von Frauen.",
  },
  "ik-kultur-ueberfuehrung": {
    successor: "p27-c-bestattungswuensche",
    note: "Der Beitrag enthält den Abschnitt „Fatwas zu Sarg, Friedhof und Überführung“.",
  },
};

export interface LegacyEntry {
  id: string;
  slug: string;
  title: string;
  area: string;
  subtopicId: string;
  origin: string;
  statusLabel: string;
  /** Centre articles that name this entry in `replacesExisting`. */
  replacedBy: FullArticle[];
  reason: ArchiveReason;
  /** The one article the entry leads to (first of replacedBy, or the editorial assignment). */
  successor?: FullArticle;
  /** For "dublette": the entry it duplicates. */
  duplicateOf?: { id: string; title: string };
  note?: string;
}

/** `replacesExisting` names catalog ids with or without the "ik-" prefix. */
const matches = (catalogId: string, named: string) => catalogId === named || catalogId === `ik-${named}`;
const centre = (id: string) => FULL_ARTICLES.find((a) => a.id === id);

function toEntry(article: KnowledgeArticleRecord, catalog: readonly KnowledgeArticleRecord[]): LegacyEntry {
  const replacedBy = FULL_ARTICLES.filter((a) => a.replacesExisting.some((r) => matches(article.id, r)));
  const base = {
    id: article.id,
    slug: article.slug,
    title: article.title,
    area: article.area,
    subtopicId: article.subtopicId,
    origin: article.legacy?.file ?? (article.id.startsWith("ik-start-") ? "Startentwurf" : "Katalog"),
    statusLabel: article.status,
    replacedBy,
  };
  if (replacedBy.length) return { ...base, reason: "ersetzt", successor: replacedBy[0] };
  const assigned = EDITORIAL_ASSIGNMENTS[article.id];
  const successor = assigned && centre(assigned.successor);
  if (assigned && successor) {
    const dup = assigned.duplicateOf ? catalog.find((o) => o.id === assigned.duplicateOf) : undefined;
    return {
      ...base,
      reason: dup ? "dublette" : "zugeordnet",
      successor,
      ...(dup ? { duplicateOf: { id: dup.id, title: dup.title } } : {}),
      note: assigned.note,
    };
  }
  return { ...base, reason: "offen" };
}

export function legacyCatalogOverview(catalog: readonly KnowledgeArticleRecord[] = KNOWLEDGE_CATALOG): LegacyEntry[] {
  return catalog.map((a) => toEntry(a, catalog));
}

/** One number for the stock (the centre articles); the archive is broken down by reason and never added to it. */
export function legacyCatalogCounts(entries = legacyCatalogOverview()) {
  const by = (r: ArchiveReason) => entries.filter((e) => e.reason === r).length;
  return {
    stock: FULL_ARTICLES.length,
    archive: entries.length,
    ersetzt: by("ersetzt"),
    dublette: by("dublette"),
    zugeordnet: by("zugeordnet"),
    offen: by("offen"),
    /** Entries that lead to a centre article. */
    withSuccessor: entries.filter((e) => e.successor).length,
  };
}

/** Archived entries grouped by their successor, in the order of the centre articles: the resolved duplicates. */
export function archiveBySuccessor(entries = legacyCatalogOverview()): { article: FullArticle; entries: LegacyEntry[] }[] {
  return FULL_ARTICLES.map((article) => ({ article, entries: entries.filter((e) => e.successor?.id === article.id) })).filter((g) => g.entries.length > 0);
}

const ARCHIVED_IDS = new Set(legacyCatalogOverview().filter((e) => e.successor).map((e) => e.id));

/** True for a catalog entry that a centre article took over: it is archive, not stock, and not delivered on its own. */
export function isArchivedCatalogEntry(id: string): boolean {
  return ARCHIVED_IDS.has(id);
}

/** Fable M5: the successor only where the reader can open it (preview, or once the successor is released). */
export function visibleSuccessorForLegacy(idOrSlug: string, preview: boolean): { id: string; title: string } | undefined {
  const s = successorForLegacy(idOrSlug);
  return s && visibleCentreArticle(s.id, preview) ? s : undefined;
}

/** The centre article an old catalog entry leads to, by catalog id or old slug (e.g. /wissen/islam/[slug]). */
export function successorForLegacy(idOrSlug: string): { id: string; title: string } | undefined {
  const entry = legacyCatalogOverview().find((e) => e.id === idOrSlug || e.slug === idOrSlug || e.id === `ik-${idOrSlug}`);
  return entry?.successor ? { id: entry.successor.id, title: entry.successor.readerQuestion ?? entry.successor.title } : undefined;
}
