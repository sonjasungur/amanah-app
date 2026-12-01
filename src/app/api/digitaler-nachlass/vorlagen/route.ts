import { NextResponse } from "next/server";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { LETTER_TEMPLATE_SET } from "@/lib/vorsorge/digital-letter-templates";

/** The preview switch is read at request time (staging may turn it on behind its password). */
export const dynamic = "force-dynamic";

/** EA-18.3: the unreviewed letter templates, only with the preview switch. No personal data. */
export async function GET() {
  if (!isKnowledgePreviewEnabled()) return NextResponse.json({ preview: false });
  return NextResponse.json({ preview: true, ...LETTER_TEMPLATE_SET });
}
