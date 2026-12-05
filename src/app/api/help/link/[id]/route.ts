import { NextResponse } from "next/server";
import { knowledgeLinkFor } from "@/lib/knowledge/context-links";

/** The preview switch is read at request time (staging may turn it on behind its password). */
export const dynamic = "force-dynamic";

/**
 * AP22 EA-05.8: the knowledge-centre link for a form field, module or old topic. `{ link: null }` when nothing fits
 * or the article cannot be opened (always outside the preview). No personal data; the same answer for everyone.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(id)) return NextResponse.json({ link: null }, { status: 400 });
  return NextResponse.json({ link: knowledgeLinkFor(id) });
}
