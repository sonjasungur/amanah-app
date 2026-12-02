import { NextResponse } from "next/server";
import { ampelAnfrage } from "@/lib/release/erbrecht-ampel";
import { antwortHeader } from "@/lib/server/gesperrte-anfrage";

export const dynamic = "force-dynamic";

/**
 * Keyword traffic light on the inheritance profile (AB-5, 02.12.2026). 403 {gesperrt:true} until the flag and every
 * text of the traffic light are released; then only for signed-in users (401) within the rate limit (429). Stateless:
 * the six profile fields are evaluated and not stored.
 */
export async function POST(request: Request) {
  const antwort = await ampelAnfrage(request);
  return NextResponse.json(antwort.body, { status: antwort.status, headers: antwortHeader(antwort) });
}
