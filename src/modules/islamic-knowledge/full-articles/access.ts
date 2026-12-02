import { ENTRY_ARTICLE, FULL_ARTICLES, type FullArticle } from "./index";
import { isEditoriallyReleased, publicArticle } from "./release";

/**
 * Who sees which knowledge-centre article (owner decision 01.12.2026). With the preview switch (staging behind its
 * password, local development) every article, withheld statements removed. Without it only articles the owner
 * released after the source checks, in their public form (no worked cases). While nothing is released the centre
 * answers 404 everywhere outside the preview. Server only.
 */
export function visibleCentreArticles(preview: boolean): FullArticle[] {
  if (preview) return [...FULL_ARTICLES];
  return FULL_ARTICLES.filter((a) => isEditoriallyReleased(a)).map((a) => publicArticle(a));
}

export function visibleEntryArticle(preview: boolean): FullArticle | null {
  if (!ENTRY_ARTICLE) return null;
  if (preview) return ENTRY_ARTICLE;
  return isEditoriallyReleased(ENTRY_ARTICLE) ? publicArticle(ENTRY_ARTICLE) : null;
}

export function visibleCentreArticle(id: string, preview: boolean): FullArticle | undefined {
  if (ENTRY_ARTICLE?.id === id) return visibleEntryArticle(preview) ?? undefined;
  return visibleCentreArticles(preview).find((a) => a.id === id);
}

/** The centre pages open outside the preview only once at least one article is released. */
export function isCentreOpen(preview: boolean): boolean {
  return preview || visibleCentreArticles(false).length > 0;
}
