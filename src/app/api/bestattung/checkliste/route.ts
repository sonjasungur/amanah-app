import { NextResponse } from "next/server";
import { parseChecklistTarget } from "@/lib/burial/checklists";
import { checklisteAntwort } from "@/lib/release/b-inhalte";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";

/** The preview switch and the release are read at request time. */
export const dynamic = "force-dynamic";

/**
 * EA-13.3: the checklist for one target (federal state or destination country and transport), never universal. Only
 * with the preview switch AND per released entry (inheritance register, subject area recht; Owner 02.12.2026,
 * Fable RC-M3); until then {preview:false}. Unknown targets: 400. The query holds no personal data.
 */
export async function GET(request: Request) {
  if (!isKnowledgePreviewEnabled()) return NextResponse.json({ preview: false }, { headers: { "Cache-Control": "no-store" } });
  const target = parseChecklistTarget(new URL(request.url).searchParams);
  if (!target) return NextResponse.json({ error: "Unbekanntes Ziel" }, { status: 400 });
  return NextResponse.json(checklisteAntwort(target), { headers: { "Cache-Control": "no-store" } });
}
