"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";

export interface KnowledgeLinkView {
  href: string;
  title: string;
  articleId: string;
}

/** Links change only with a release, so one request per id and page load is enough. */
const cache = new Map<string, Promise<KnowledgeLinkView | null>>();

export function loadKnowledgeLink(id: string): Promise<KnowledgeLinkView | null> {
  let pending = cache.get(id);
  if (!pending) {
    pending = fetch(`/api/help/link/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => (body?.link as KnowledgeLinkView | null | undefined) ?? null)
      .catch(() => null);
    cache.set(id, pending);
  }
  return pending;
}

/** For tests. */
export function clearKnowledgeLinkCache() {
  cache.clear();
}

/**
 * AP22 EA-05.8: "Mehr dazu im Wissenszentrum" for a form field id (HELP_FIELD_IDS), a module id (e.g. "ghusl-kafan")
 * or an old topic. Renders nothing until the server names a link, and nothing at all where the article cannot be
 * opened (outside the preview), so there is never a dead link.
 */
export function KnowledgeContextLink({ id, label = "Mehr dazu im Wissenszentrum", className = "" }: { id: string; label?: string; className?: string }) {
  const [link, setLink] = useState<KnowledgeLinkView | null>(null);
  useEffect(() => {
    let active = true;
    void loadKnowledgeLink(id).then((l) => {
      if (active) setLink(l);
    });
    return () => {
      active = false;
    };
  }, [id]);
  if (!link) return null;
  return (
    <Link href={link.href} className={`inline-flex items-center gap-1.5 text-sm text-primary underline ${className}`} data-testid="knowledge-context-link" title={link.title}>
      <BookOpen size={16} aria-hidden />
      <span>
        {label}: {link.title}
      </span>
    </Link>
  );
}
