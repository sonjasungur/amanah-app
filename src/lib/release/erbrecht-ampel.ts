import "server-only";
import { isInheritanceHintsEnabled } from "@/lib/flags/inheritance-hints";
import { STANDARD_BAUSTEINE, anmeldungUndLimit, leseJsonMitGrenze, type AnfrageAbgelehnt, type AnfrageBausteine } from "@/lib/server/gesperrte-anfrage";
import { FACHGEBIETE } from "./release-list";
import { ampelTexte, type ErbrechtEintraege } from "./erbrecht-freigabe";
import type { AmpelErgebnis, InheritanceHintCode, InheritanceTrafficLight } from "./erbrecht-typen";

/**
 * Keyword traffic light on the inheritance profile, on the server only (AB-5, 02.12.2026). Finding: the threshold
 * ("more than 33" for Sadaqa Jariya from the estate = the one-third limit of the Waṣiyya) and the keyword rules ("alles",
 * excluding daughters) are religious and legal statements, and the result (red/yellow/green) is a verdict the person
 * may act on. So neither rules nor codes stay in the browser: the client sends the few profile fields after the
 * release and receives only the released texts.
 */
export interface AmpelEingabe {
  desiredWasiyyah: string;
  desiredSadaqaJariya: string;
  stepchildren: boolean | null;
  nonMuslimRelatives: boolean | null;
  foreignProperty: boolean | null;
  companyGmbH: boolean | null;
}

export interface AmpelBefund {
  status: InheritanceTrafficLight;
  warnings: InheritanceHintCode[];
  recommendations: InheritanceHintCode[];
}

/** The former checkInheritance (validation.ts), unchanged in its rules. */
export function checkInheritance(profile: AmpelEingabe): AmpelBefund {
  const warnings: InheritanceHintCode[] = [];
  const recommendations: InheritanceHintCode[] = [];
  let status: InheritanceTrafficLight = "green";
  const wasiyyah = profile.desiredWasiyyah.toLowerCase();

  if (/\balles\b/.test(wasiyyah) || wasiyyah.includes("100%")) {
    warnings.push("alles");
    status = "red";
  }
  if (/\btöchter|\btochter/.test(wasiyyah) && wasiyyah.includes("ausschlie")) {
    warnings.push("toechter");
    status = "red";
  }
  if (profile.desiredSadaqaJariya && parseFloat(profile.desiredSadaqaJariya.replace(/[^0-9.]/g, "")) > 33) {
    warnings.push("sadaqa-drittel");
    if (status !== "red") status = "yellow";
  }
  if (profile.stepchildren && !profile.desiredWasiyyah) {
    recommendations.push("stiefkinder");
    if (status === "green") status = "yellow";
  }
  if (profile.nonMuslimRelatives) {
    recommendations.push("nicht-muslimisch");
    if (status === "green") status = "yellow";
  }
  if (profile.foreignProperty || profile.companyGmbH) {
    recommendations.push("ausland-firma");
    if (status === "green") status = "yellow";
  }
  if (warnings.length === 0 && recommendations.length === 0) recommendations.push("grunddaten");
  return { status, warnings, recommendations };
}

const BOOL = ["stepchildren", "nonMuslimRelatives", "foreignProperty", "companyGmbH"] as const;

/** Strict input: exactly these six fields, texts at most 2000 characters, yes/no/unknown as true/false/null. */
export function parseAmpelEingabe(body: unknown): AmpelEingabe | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const erlaubt = new Set<string>(["desiredWasiyyah", "desiredSadaqaJariya", ...BOOL]);
  if (Object.keys(b).some((k) => !erlaubt.has(k))) return null;
  for (const k of ["desiredWasiyyah", "desiredSadaqaJariya"]) if (typeof b[k] !== "string" || (b[k] as string).length > 2000) return null;
  if (BOOL.some((k) => b[k] !== null && typeof b[k] !== "boolean")) return null;
  return b as unknown as AmpelEingabe;
}

export interface AmpelOptionen {
  flag?: boolean;
  areas?: unknown;
  eintraege?: ErbrechtEintraege;
}

/** Released: the product flag (lawyer approval) and every text of the traffic light released. */
export function ampelFreigegeben({ flag = isInheritanceHintsEnabled(), areas = FACHGEBIETE, eintraege }: AmpelOptionen = {}): boolean {
  return ampelTexte({ flag, areas, eintraege }) !== null;
}

export type AmpelAntwort = { status: 403; body: { gesperrt: true } } | { status: 400; body: { fehler: string } } | { status: 200; body: AmpelErgebnis } | AnfrageAbgelehnt;

/** POST /api/testament/ampel: lock (403), login (401), rate limit (429), size (413), input (400), then the released texts. */
export async function ampelAnfrage(request: Request, { flag = isInheritanceHintsEnabled(), areas = FACHGEBIETE, eintraege }: AmpelOptionen = {}, bausteine: AnfrageBausteine = STANDARD_BAUSTEINE): Promise<AmpelAntwort> {
  const texte = ampelTexte({ flag, areas, eintraege });
  if (!texte) return { status: 403, body: { gesperrt: true } };
  const zugang = await anmeldungUndLimit(request, "ampel", bausteine);
  if ("status" in zugang) return zugang;
  const body = await leseJsonMitGrenze(request);
  if ("status" in body) return body;
  const eingabe = parseAmpelEingabe(body.wert);
  if (!eingabe) return { status: 400, body: { fehler: "Ungültige Eingabe." } };
  const befund = checkInheritance(eingabe);
  return {
    status: 200,
    body: {
      status: befund.status,
      label: texte.labels[befund.status],
      hinweis: texte.hinweis,
      warnungen: befund.warnings.map((c) => texte.texte[c]),
      empfehlungen: befund.recommendations.map((c) => texte.texte[c]),
    },
  };
}
