import "server-only";
import type { AkId } from "../types";

/**
 * Exclusion criteria R1 §10 (AK-01 to AK-28), shortened. Source: ap21-rechtsgrundlagen/R1-DEUTSCHES-ERBRECHT.md §10.
 *
 * wirkung:
 * - "keine_quoten": statute, marital property regime or the circle of heirs is uncertain → no German numbers at all.
 * - "quoten_mit_vorbehalt": statutory quotas stay exact, but values, design or display need legal review → numbers are
 *   calculated for review only (status "sonderfall"), never displayed.
 * The split is a proposal of this draft (Prüfpunkt für die Kanzlei), not part of R1.
 */
export const AUSSCHLUSSKRITERIEN: Record<AkId, { kurz: string; ruleIds: string[]; wirkung: "keine_quoten" | "quoten_mit_vorbehalt" }> = {
  "AK-01": { kurz: "Gewöhnlicher Aufenthalt nicht eindeutig in Deutschland", ruleIds: ["R1-084"], wirkung: "keine_quoten" },
  "AK-02": { kurz: "Türkische Staatsangehörigkeit (Nachlassabkommen)", ruleIds: ["R1-091"], wirkung: "keine_quoten" },
  "AK-03": { kurz: "Iranische Staatsangehörigkeit (Niederlassungsabkommen)", ruleIds: ["R1-092"], wirkung: "keine_quoten" },
  "AK-04": { kurz: "Rechtswahl oder Testament mit Bezug auf Heimatrecht", ruleIds: ["R1-085", "R1-090"], wirkung: "keine_quoten" },
  "AK-05": { kurz: "Vermögen in einem Drittstaat", ruleIds: ["R1-089"], wirkung: "keine_quoten" },
  "AK-06": { kurz: "Bindendes gemeinschaftliches Testament oder Erbvertrag", ruleIds: ["R1-065", "R1-066", "R1-067"], wirkung: "keine_quoten" },
  "AK-07": { kurz: "Güterstand unbekannt oder Ehe mit Auslandsbezug", ruleIds: ["R1-093", "R1-094"], wirkung: "keine_quoten" },
  // Gütergemeinschaft: quotas with reservation. Wahl-Zugewinngemeinschaft is additionally never calculated (deutsch.ts).
  "AK-08": { kurz: "Gütergemeinschaft oder Wahl-Zugewinngemeinschaft", ruleIds: ["R1-021", "R1-025"], wirkung: "quoten_mit_vorbehalt" },
  "AK-09": { kurz: "Mehrehe, nur religiös geschlossene Ehe oder Auslandsehe mit unklarer Wirksamkeit", ruleIds: ["R1-026"], wirkung: "keine_quoten" },
  "AK-10": { kurz: "Laufendes Scheidungs- oder Eheaufhebungsverfahren", ruleIds: ["R1-023", "R1-069"], wirkung: "keine_quoten" },
  "AK-11": { kurz: "Unternehmen oder Gesellschaftsbeteiligung", ruleIds: ["R1-083"], wirkung: "quoten_mit_vorbehalt" },
  // Hof nach Höfeordnung: Sondererbfolge, BGB-Quoten beschreiben den Hof nicht (Fable M5).
  "AK-12": { kurz: "Land- oder forstwirtschaftlicher Betrieb, Hof", ruleIds: ["R1-031"], wirkung: "keine_quoten" },
  "AK-13": { kurz: "Minderjährige Erben", ruleIds: ["R1-056", "R1-057", "R1-076"], wirkung: "quoten_mit_vorbehalt" },
  "AK-14": { kurz: "Erben mit Behinderung oder Sozialleistungsbezug", ruleIds: ["R1-054"], wirkung: "quoten_mit_vorbehalt" },
  "AK-15": { kurz: "Überschuldeter Erbe oder Verschwender", ruleIds: ["R1-039"], wirkung: "quoten_mit_vorbehalt" },
  "AK-16": { kurz: "Erb-, Pflichtteils- oder Zuwendungsverzicht", ruleIds: ["R1-030", "R1-040"], wirkung: "keine_quoten" },
  "AK-17": { kurz: "Zweifel an Testierfähigkeit, unter 18, Leseunfähigkeit", ruleIds: ["R1-059"], wirkung: "quoten_mit_vorbehalt" },
  "AK-18": { kurz: "Wunsch nach Pflichtteilsentziehung oder Enterbung wegen Religion/Lebenswandel", ruleIds: ["R1-038"], wirkung: "quoten_mit_vorbehalt" },
  "AK-19": { kurz: "Schenkungen, Ausstattungen, Anrechnungsbestimmungen", ruleIds: ["R1-035", "R1-036", "R1-037"], wirkung: "quoten_mit_vorbehalt" },
  "AK-20": { kurz: "Adoption, unklare Vaterschaft, Stiefkinder", ruleIds: ["R1-004", "R1-005"], wirkung: "keine_quoten" },
  "AK-21": { kurz: "Kinder aus anderen Beziehungen bei Zugewinngemeinschaft", ruleIds: ["R1-015"], wirkung: "quoten_mit_vorbehalt" },
  "AK-22": { kurz: "Bedingungen, Verwirkungsklauseln, Vor- und Nacherbschaft, Dauervollstreckung", ruleIds: ["R1-033", "R1-054", "R1-081"], wirkung: "quoten_mit_vorbehalt" },
  "AK-23": { kurz: "Bloßer Verweis auf islamisches Erbrecht oder Bestimmung durch Dritte", ruleIds: ["R1-044", "R1-073"], wirkung: "quoten_mit_vorbehalt" },
  "AK-24": { kurz: "Überschuldeter oder unklarer Nachlass, Mahr-Schuld, Zugewinnausgleich offen", ruleIds: ["R1-027", "R1-075", "R1-076"], wirkung: "quoten_mit_vorbehalt" },
  "AK-25": { kurz: "Schwangerschaft beim Erbfall, Verschollene, gleichzeitiger Tod", ruleIds: ["R1-001", "R1-012"], wirkung: "keine_quoten" },
  "AK-26": { kurz: "Verwandtenehe oder mehrfache Verwandtschaft", ruleIds: ["R1-009"], wirkung: "keine_quoten" },
  "AK-27": { kurz: "Gesetzliche Erben ab der 3. Ordnung", ruleIds: ["R1-007", "R1-008", "R1-013"], wirkung: "quoten_mit_vorbehalt" },
  "AK-28": { kurz: "Steuerliche Fragen", ruleIds: ["R1-097"], wirkung: "quoten_mit_vorbehalt" },
};

export function akVerhindertQuoten(ids: AkId[]): boolean {
  return ids.some((id) => AUSSCHLUSSKRITERIEN[id].wirkung === "keine_quoten");
}
