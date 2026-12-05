import { NextResponse } from "next/server";
import { regelnAntwort } from "@/lib/release/b-inhalte";

/** The preview switch and the release are read at request time. */
export const dynamic = "force-dynamic";

/**
 * Rule boxes of the Janazah forms: only with the preview switch AND per released rule text (release list of Strang C,
 * art "regeltext"; Owner 02.12.2026, Fable RC-M3). Until then {preview:false}. No personal data.
 */
export async function GET() {
  return NextResponse.json(regelnAntwort(), { headers: { "Cache-Control": "no-store" } });
}
