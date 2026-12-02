import { NextResponse } from "next/server";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { parseChecklistTarget } from "@/lib/burial/checklists";
import { checklistFor } from "@/lib/burial/checklist-data";

/** The preview switch is read at request time (staging may turn it on behind its password). */
export const dynamic = "force-dynamic";

/**
 * EA-13.3: the unreviewed checklist for one target (federal state or destination country and
 * transport). Only with the preview switch; never a universal list. The query holds no personal data.
 */
export async function GET(request: Request) {
  if (!isKnowledgePreviewEnabled()) return NextResponse.json({ preview: false });
  const target = parseChecklistTarget(new URL(request.url).searchParams);
  if (!target) return NextResponse.json({ error: "Unbekanntes Ziel" }, { status: 400 });
  return NextResponse.json({ preview: true, ...checklistFor(target) });
}
