import { NextResponse } from "next/server";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { availableArticlesFor, getFieldHelp, toFieldHelpView } from "@/lib/help/registry";
import { isFieldHelpId } from "@/lib/help/types";

/** The preview switch is read at request time (staging may turn it on behind its password). */
export const dynamic = "force-dynamic";

/**
 * AP22 EA-01.3: one field help text, by id (the three older ids or a form path from HELP_FIELD_IDS, e.g.
 * "janazah.ghusl"). No personal data; the same answer for everyone.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isFieldHelpId(id)) return NextResponse.json({ error: "Hilfetext nicht gefunden" }, { status: 404 });
  const entry = getFieldHelp(id);
  const preview = isKnowledgePreviewEnabled();
  // Knowledge-centre articles are reachable with the preview switch or once editorially released (owner 01.12.2026).
  const availableArticles = availableArticlesFor(entry, preview);
  return NextResponse.json({ help: toFieldHelpView(entry, { preview, availableArticles }) });
}
