import raw from "./checklisten-bestattung.json";

/**
 * AP22 EA-13.2/13.3: document checklists for a burial in Germany (per federal state) and for a
 * repatriation (per destination country and transport). Source: recherche/checklisten-bestattung.json
 * (unreviewed draft of 27.11.2026, copied unchanged). Never shown as one universal list: without a
 * federal state or a destination country nothing is listed (the research's own rule).
 * Wasiyya prepares and records; it applies for nothing and carries nothing out.
 */

export const BUNDESLAENDER: Record<string, string> = {
  BW: "Baden-Württemberg",
  BY: "Bayern",
  BE: "Berlin",
  BB: "Brandenburg",
  HB: "Bremen",
  HH: "Hamburg",
  HE: "Hessen",
  MV: "Mecklenburg-Vorpommern",
  NI: "Niedersachsen",
  NW: "Nordrhein-Westfalen",
  RP: "Rheinland-Pfalz",
  SL: "Saarland",
  SN: "Sachsen",
  ST: "Sachsen-Anhalt",
  SH: "Schleswig-Holstein",
  TH: "Thüringen",
};

/** Destination countries of the research (Datenlandkarte §4.3 plus Senegal), then "other". */
export const REPATRIATION_COUNTRIES: Record<string, string> = {
  TR: "Türkei",
  MA: "Marokko",
  BA: "Bosnien und Herzegowina",
  XK: "Kosovo",
  AL: "Albanien",
  EG: "Ägypten",
  TN: "Tunesien",
  DZ: "Algerien",
  PK: "Pakistan",
  AF: "Afghanistan",
  SY: "Syrien",
  IQ: "Irak",
  IR: "Iran",
  LB: "Libanon",
  SN: "Senegal",
  other: "Anderes Land",
};

export type Transport = "luft" | "strasse" | "unbekannt";

export const TRANSPORT_LABELS: Record<Transport, string> = {
  luft: "Flugzeug",
  strasse: "Straße (Fahrzeug)",
  unbekannt: "Noch unbekannt",
};

export interface ChecklistEntry {
  id: string;
  titel: string;
  gilt_fuer: "deutschland" | "ueberfuehrung";
  bundesland?: string[];
  zielland?: string[];
  transportart?: Transport[];
  abgangs_bundesland?: string[];
  bedingung?: string;
  dokument: string;
  behoerde: string;
  bezugsquelle: string;
  verantwortlich: string;
  hinweis: string;
  quelle_link: string;
  stand: string;
  verifiziert: boolean;
  beleg?: string;
}

interface ChecklistFile {
  _kopf: string;
  eintraege: ChecklistEntry[];
}

const FILE = raw as unknown as ChecklistFile;

/** "UNGEPRÜFT – Entwurf, Stand 27.11.2026" */
export const CHECKLIST_STATUS = FILE._kopf;
export const CHECKLIST_ENTRIES: readonly ChecklistEntry[] = FILE.eintraege;

export const CHECKLIST_NOTICE =
  "Ungeprüfter Entwurf zur Orientierung, keine Rechtsberatung. Welche Unterlagen wirklich nötig sind, sagen Bestatter, Standesamt und Konsulat. Wasiyya beantragt nichts und führt nichts selbst durch.";

export const BELEG_LABELS: Record<string, string> = {
  amtlich_geoeffnet: "amtliche Quelle geprüft",
  amtlich_aus_artikel: "amtliche Quelle (aus Wissensartikel)",
  suchauszug: "nur Suchauszug",
  sekundaer: "Sekundärquelle",
  offen: "offen – beim Konsulat/Bestatter erfragen",
};

export type ChecklistTarget =
  | { kind: "germany"; bundesland: string }
  | { kind: "repatriation"; country: string; transport: Transport | ""; bundesland: string };

export interface ChecklistResult {
  entries: ChecklistEntry[];
  /** Why there is no (complete) list yet, in plain words; empty when the list is complete. */
  missing: string[];
}

/**
 * The entries for one target. Germany needs a federal state. A repatriation needs a known destination
 * country; the transport defaults to "unknown" (only entries that also apply then), and the burial
 * permit (Leichenpass) depends on the federal state where the transport starts.
 */
export function checklistFor(target: ChecklistTarget): ChecklistResult {
  if (target.kind === "germany") {
    if (!BUNDESLAENDER[target.bundesland]) return { entries: [], missing: ["Bundesland wählen, damit die Unterlagen für Deutschland erscheinen."] };
    return { entries: CHECKLIST_ENTRIES.filter((e) => e.gilt_fuer === "deutschland" && e.bundesland?.includes(target.bundesland)), missing: [] };
  }
  if (!target.country) return { entries: [], missing: ["Zielland wählen, damit die Unterlagen für die Überführung erscheinen."] };
  if (target.country === "other" || !REPATRIATION_COUNTRIES[target.country]) {
    return { entries: [], missing: ["Für dieses Land gibt es noch keine Liste: offen – beim Konsulat oder Bestatter erfragen."] };
  }
  const transport: Transport = target.transport || "unbekannt";
  const hasState = Boolean(BUNDESLAENDER[target.bundesland]);
  const entries = CHECKLIST_ENTRIES.filter((e) => {
    if (e.gilt_fuer !== "ueberfuehrung" || !e.zielland?.includes(target.country)) return false;
    if (e.transportart && !e.transportart.includes(transport)) return false;
    if (e.abgangs_bundesland) return hasState && e.abgangs_bundesland.includes(target.bundesland);
    return true;
  });
  const missing = hasState ? [] : ["Bundesland wählen: Davon hängt ab, wer den Leichenpass ausstellt."];
  if (!target.transport) missing.push("Transportart wählen: Für Flug oder Straße können weitere Unterlagen gelten.");
  return { entries, missing };
}
