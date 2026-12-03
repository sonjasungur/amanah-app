/**
 * RC-N1/RC-N2 (Fable Nachprüfung 1): the scope a release is bound to, as the node scripts compute it from the source
 * files. Must give the same result as src/lib/release/b-inhalte.ts (a test compares both with the shipped registers).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const contentHash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

/** The value with all object keys sorted (array order is part of the content). */
export function stabil(value) {
  if (Array.isArray(value)) return value.map(stabil);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, stabil(value[k])]));
}

const ohne = (o, felder) => Object.fromEntries(Object.entries(o).filter(([k]) => !felder.includes(k)));
const CHECKLISTE_TEXT = ["id", "titel", "bedingung", "dokument", "behoerde", "bezugsquelle", "verantwortlich", "hinweis", "quelle_link"];
const VORLAGE_TEXT = ["id", "titel", "betreff", "text", "schritte", "anlagen", "versandweg", "hinweise", "quelle"];

/**
 * Statements taken out of the client code (register ids hinweis.*): where they stood. They have no source file and no
 * delivery path; showing one again needs a code change, a scope entry here and a new release.
 */
export const HINWEIS_GELTUNG = {
  "hinweis.bestattung-bundesland": { anzeige: ["bestattung:feld-bundesland"] },
  "hinweis.behandlungswuensche-verbindlich": { anzeige: ["behandlungswuensche:formular", "dokument:notfallinfo-gesundheit"] },
  "hinweis.behandlungswuensche-paket": { anzeige: ["notfallpaket:teil-gesundheit"] },
  "hinweis.ueberfuehrung-dauer-kosten": { anzeige: ["bestattung:hinweis-ueberfuehrung"] },
  "hinweis.dokumente-rechtsform": { anzeige: ["dokument:familienmappe-rechtlich-zu-klaeren"] },
  "hinweis.bestatter-fristen": { anzeige: ["dokument:janazah-naechste-schritte"] },
};

/** Register id -> scope for every checklist entry and letter template of the source files. */
export function bGeltungen(root = ROOT) {
  const lies = (rel) => JSON.parse(readFileSync(path.join(root, rel), "utf8"));
  const listen = lies("src/lib/burial/checklisten-bestattung.json");
  const briefe = lies("src/lib/digital-letters/schreibvorlagen-digital.json");
  const kopf = { status: briefe.hinweis, rule: briefe.grundregel, briefkopf: { absender: briefe.briefkopf.absender, empfaenger: briefe.briefkopf.empfaenger } };
  return new Map([
    ...Object.entries(HINWEIS_GELTUNG).map(([id, g]) => [id, stabil(g)]),
    ...listen.eintraege.map((e) => [`checkliste.${e.id}`, stabil({ ...ohne(e, CHECKLISTE_TEXT), aufbau: contentHash(stabil(e)) })]),
    ...briefe.vorlagen.map((t) => [`vorlage.${t.id}`, stabil({ ...ohne(t, VORLAGE_TEXT), kopf, aufbau: contentHash(stabil(t)) })]),
  ]);
}
