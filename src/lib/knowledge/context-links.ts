import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { getFieldHelp } from "@/lib/help/registry";
import { isFieldHelpId } from "@/lib/help/types";
import { getCentreArticle } from "@/modules/islamic-knowledge/full-articles/rubrics";
import { successorForLegacy } from "@/modules/islamic-knowledge/legacy-overview";
import { isEditoriallyReleased } from "@/modules/islamic-knowledge/full-articles/release";
import { visibleCentreArticle } from "@/modules/islamic-knowledge/full-articles/access";

/**
 * AP22 EA-05.8: the knowledge-centre article that fits a form field or a topic, for links from the planning forms.
 * Server only (reads the drafts); client code uses /api/help/link/[id] or the component
 * components/help/knowledge-link.tsx.
 *
 * A link is given only where the reader can open the article: with the preview switch (staging behind its password,
 * local development) or for an article the owner released after the source checks (full-articles/release.ts).
 */

/** Dashboard modules (lib/modules/config.ts ids) and the article that explains the topic. */
export const TOPIC_ARTICLES: Readonly<Record<string, string>> = {
  notfallkarte: "p27-a-vorsorge-dokumente",
  krankheit: "p25-b-krankheit-tod",
  vollmacht: "p27-a-vorsorge-dokumente",
  betreuung: "p27-a-vorsorge-dokumente",
  janazah: "p27-c-bestattungswuensche",
  "ghusl-kafan": "p25-c-ghusl-kafan",
  bestattung: "p25-e-bestattung-deutschland",
  testament: "p25-d-testament-wasiyya",
  "schulden-amanah": "p25-d-schulden-amana",
  barzakh: "p25-f-barzakh",
  "sadaqa-jariya": "p25-f-sadaqa-jariya-wissen",
  familie: "p25-d-persoenliche-wuensche",
};

export interface KnowledgeLink {
  href: string;
  title: string;
  articleId: string;
}

/** Which article an id points to, without looking at availability. Order: field help, module, old catalog, article. */
export function knowledgeArticleIdFor(fieldOrTopicId: string): string | undefined {
  if (isFieldHelpId(fieldOrTopicId)) return getFieldHelp(fieldOrTopicId).artikelSlug;
  if (Object.prototype.hasOwnProperty.call(TOPIC_ARTICLES, fieldOrTopicId)) return TOPIC_ARTICLES[fieldOrTopicId];
  const successor = successorForLegacy(fieldOrTopicId);
  if (successor) return successor.id;
  return getCentreArticle(fieldOrTopicId) ? fieldOrTopicId : undefined;
}

/**
 * The link for a field id (e.g. "janazah.ghusl"), a module id (e.g. "ghusl-kafan"), an old catalog id or slug, or a
 * centre article id. Null when nothing fits or the article cannot be opened.
 */
export function knowledgeLinkFor(fieldOrTopicId: string, options: { preview?: boolean } = {}): KnowledgeLink | null {
  const articleId = knowledgeArticleIdFor(fieldOrTopicId);
  const article = articleId ? getCentreArticle(articleId) : undefined;
  if (!article) return null;
  // Owner decision 01.12.2026: outside the preview only an editorially released article (it opens there too).
  const preview = options.preview ?? isKnowledgePreviewEnabled();
  if (!preview && !isEditoriallyReleased(article)) return null;
  // Fable N4: the title from the visible form, so an unreleased reader question is never used as link text.
  const visible = visibleCentreArticle(article.id, preview);
  if (!visible) return null;
  return { href: `/wissen/zentrum/artikel/${article.id}`, title: visible.readerQuestion ?? visible.title, articleId: article.id };
}
