import { NextResponse } from "next/server";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { OPTION_NOTES, PRAYER_PLACE_SOURCE, RULE_SETS } from "@/lib/vorsorge/rule-texts";

/** The preview switch is read at request time (staging may turn it on behind its password). */
export const dynamic = "force-dynamic";

/** Unreviewed rule boxes of the Janazah forms: only with the preview switch. No personal data. */
export async function GET() {
  if (!isKnowledgePreviewEnabled()) return NextResponse.json({ preview: false });
  return NextResponse.json({ preview: true, rules: RULE_SETS, notes: OPTION_NOTES, prayerPlaceSource: PRAYER_PLACE_SOURCE });
}
