import { NextResponse } from "next/server";
import { modellrechnungAnfrage } from "@/lib/inheritance/modellrechnung";

/** Flag and release are read per request; nothing is cached. */
export const dynamic = "force-dynamic";

/**
 * Farāʾiḍ model calculation on the server (Owner 02.12.2026). Answers 403 {gesperrt:true} until the rule set is
 * scholar-reviewed, the preparation flag is on and the subject areas religion and recht are released; then only for
 * signed-in users (401) within the rate limit (429). Stateless: nothing is stored, the body holds only counts and
 * yes/no answers (FaraidCaseInput).
 */
export async function POST(request: Request) {
  const antwort = await modellrechnungAnfrage(request);
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (antwort.status === 429 && antwort.retryAfterMs) headers["Retry-After"] = String(Math.ceil(antwort.retryAfterMs / 1000));
  return NextResponse.json(antwort.body, { status: antwort.status, headers });
}
