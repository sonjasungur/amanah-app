import { NextResponse } from "next/server";
import { vorlagenAntwort } from "@/lib/release/b-inhalte";

/** The preview switch and the release are read at request time. */
export const dynamic = "force-dynamic";

/**
 * EA-18.3 letter templates: only with the preview switch AND per released template (inheritance register, subject
 * area recht; Owner 02.12.2026, Fable RC-M3). Until then {preview:false}. No personal data.
 */
export async function GET() {
  return NextResponse.json(vorlagenAntwort(), { headers: { "Cache-Control": "no-store" } });
}
