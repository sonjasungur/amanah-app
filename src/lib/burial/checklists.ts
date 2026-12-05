/**
 * AP22 EA-13.2/13.3: document checklists for a burial in Germany (per federal state) and for a
 * repatriation (per destination country and transport). Source: recherche/checklisten-bestattung.json
 * (unreviewed draft of 27.11.2026, copied unchanged). Never shown as one universal list: without a
 * federal state or a destination country nothing is listed (the research's own rule).
 * Wasiyya prepares and records; it applies for nothing and carries nothing out.
 *
 * This module is client-safe: constants, types and pure filters. The entries themselves are an
 * unreviewed legal draft and stay on the server (lib/burial/checklist-data.ts, /api/bestattung/checkliste);
 * they are sent only with the preview switch.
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

/** Header of the research file (recherche/checklisten-bestattung.json, "_kopf"). */
export const CHECKLIST_STATUS = "UNGEPRÜFT – Entwurf, Stand 27.11.2026";

export const CHECKLIST_NOTICE =
  "Ungeprüfter Entwurf zur Orientierung, keine Rechtsberatung. Welche Unterlagen wirklich nötig sind, sagen Bestatter, Standesamt und Konsulat. Wasiyya beantragt nichts und führt nichts selbst durch.";

/** RC-N6: marks of a list whose entries are all released (the server sends freigegeben:true). */
export const CHECKLIST_STATUS_RELEASED = "Freigegeben nach fachlicher Prüfung";
export const CHECKLIST_NOTICE_RELEASED =
  "Zur Orientierung, keine Rechtsberatung. Welche Unterlagen wirklich nötig sind, sagen Bestatter, Standesamt und Konsulat. Wasiyya beantragt nichts und führt nichts selbst durch.";
export const CHECKLIST_INCOMPLETE = "Diese Liste ist unvollständig: Noch nicht alle Unterlagen sind freigegeben.";

export const checklistHeader = (released: boolean | undefined): string =>
  released ? `${CHECKLIST_STATUS_RELEASED}. ${CHECKLIST_NOTICE_RELEASED}` : `${CHECKLIST_STATUS}. ${CHECKLIST_NOTICE}`;

/** The mark of one entry: released entries carry no "unreviewed" mark; the source quality stays visible. */
export function checklistEntryMark(e: Pick<ChecklistEntry, "verifiziert" | "beleg">, released: boolean | undefined): string {
  const beleg = e.beleg && BELEG_LABELS[e.beleg] ? ` (${BELEG_LABELS[e.beleg]})` : "";
  if (released) return `freigegeben${beleg}`;
  return e.verifiziert ? "geprüft" : `ungeprüft${beleg}`;
}

export const BELEG_LABELS: Record<string, string> = {
  amtlich_geoeffnet: "amtliche Quelle geprüft",
  amtlich_aus_artikel: "amtliche Quelle (aus Wissensartikel)",
  suchauszug: "nur Suchauszug",
  sekundaer: "Sekundärquelle",
  offen: "offen – beim Konsulat/Bestatter erfragen",
};

/** Own keys only: "constructor", "__proto__" or "toString" are no federal state or country (Fable N14a). */
const has = (o: object, key: string): boolean => Object.hasOwn(o, key);

export type ChecklistTarget =
  | { kind: "germany"; bundesland: string }
  | { kind: "repatriation"; country: string; transport: Transport | ""; bundesland: string };

export interface ChecklistResult {
  entries: ChecklistEntry[];
  /** Why there is no (complete) list yet, in plain words; empty when the list is complete. */
  missing: string[];
  /** Set by the server: every entry sent is released (RC-N6). */
  freigegeben?: boolean;
  /** Set by the server: further entries for this target exist but are not released. */
  unvollstaendig?: boolean;
}

/** Why there is no (complete) list yet, in plain words. Needs no checklist data. */
// RC-M3 (Owner 02.12.2026): usage hints only; the former wording named legal consequences ("Davon hängt ab, wer den
// Leichenpass ausstellt.", "Für Flug oder Straße können weitere Unterlagen gelten.") – see INTEGRATION-RC1.md.
export function checklistMissing(target: ChecklistTarget): string[] {
  if (target.kind === "germany") return has(BUNDESLAENDER, target.bundesland) ? [] : ["Bundesland wählen, damit die Unterlagen für Deutschland erscheinen."];
  if (!target.country) return ["Zielland wählen, damit die Unterlagen für die Überführung erscheinen."];
  if (target.country === "other" || !has(REPATRIATION_COUNTRIES, target.country)) return ["Für dieses Land gibt es noch keine Liste: offen – beim Konsulat oder Bestatter erfragen."];
  const missing = has(BUNDESLAENDER, target.bundesland) ? [] : ["Bundesland wählen, damit die Unterlagen für die Überführung vollständig erscheinen."];
  if (!target.transport) missing.push("Transportart wählen, damit die Unterlagen vollständig erscheinen.");
  return missing;
}

/**
 * The entries for one target, from the given list. Germany needs a federal state. A repatriation needs
 * a known destination country; the transport defaults to "unknown" (only entries that also apply then),
 * and the burial permit (Leichenpass) depends on the federal state where the transport starts.
 */
export function filterChecklist(all: readonly ChecklistEntry[], target: ChecklistTarget): ChecklistResult {
  const missing = checklistMissing(target);
  if (target.kind === "germany") {
    if (!has(BUNDESLAENDER, target.bundesland)) return { entries: [], missing };
    return { entries: all.filter((e) => e.gilt_fuer === "deutschland" && e.bundesland?.includes(target.bundesland)), missing };
  }
  if (!target.country || target.country === "other" || !has(REPATRIATION_COUNTRIES, target.country)) return { entries: [], missing };
  const transport: Transport = target.transport || "unbekannt";
  const hasState = Boolean(has(BUNDESLAENDER, target.bundesland));
  const entries = all.filter((e) => {
    if (e.gilt_fuer !== "ueberfuehrung" || !e.zielland?.includes(target.country)) return false;
    if (e.transportart && !e.transportart.includes(transport)) return false;
    if (e.abgangs_bundesland) return hasState && e.abgangs_bundesland.includes(target.bundesland);
    return true;
  });
  return { entries, missing };
}

/** The query string of a target for /api/bestattung/checkliste. */
export function checklistQuery(target: ChecklistTarget): string {
  const p = new URLSearchParams({ kind: target.kind, bundesland: target.bundesland });
  if (target.kind === "repatriation") {
    p.set("country", target.country);
    p.set("transport", target.transport);
  }
  return p.toString();
}

/** Parses a target from a query string; null for anything unknown. */
export function parseChecklistTarget(params: URLSearchParams): ChecklistTarget | null {
  const kind = params.get("kind");
  const bundesland = params.get("bundesland") ?? "";
  if (bundesland && !has(BUNDESLAENDER, bundesland)) return null;
  if (kind === "germany") return { kind, bundesland };
  if (kind !== "repatriation") return null;
  const country = params.get("country") ?? "";
  const transport = (params.get("transport") ?? "") as Transport | "";
  if (country && !has(REPATRIATION_COUNTRIES, country)) return null;
  if (transport && !has(TRANSPORT_LABELS, transport)) return null;
  return { kind, country, transport, bundesland };
}
