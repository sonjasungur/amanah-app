import { NextResponse } from "next/server";
import { modellrechnungAntwort } from "@/lib/inheritance/modellrechnung";

/** Flag and release are read per request; nothing is cached. */
export const dynamic = "force-dynamic";

/**
 * Farāʾiḍ model calculation on the server (Owner 02.12.2026). Answers 403 {gesperrt:true} until the rule set is
 * scholar-reviewed, the preparation flag is on and the subject areas religion and recht are released. Stateless:
 * nothing is stored, the body holds only counts and yes/no answers (FaraidCaseInput).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const antwort = modellrechnungAntwort(body);
  return NextResponse.json(antwort.body, { status: antwort.status, headers: { "Cache-Control": "no-store" } });
}
