#!/usr/bin/env node
/**
 * Owner 02.12.2026 (AB-7): checks the per-text releases of the inheritance register
 * (src/lib/release/erbrecht-inhalte.json) before a release or deployment.
 * - structure: unique ids, subject areas only religion/medizin/recht (never empty; medizin for B checklists, RC-M3),
 *   a freigabe record per text
 * - RC-N9: every entry, active or not, carries at least the minimum subject areas fixed outside the register
 *   (scripts/release-mindest.mjs); an id without a fixed minimum is a finding
 * - RC-N1: every B checklist entry and letter template carries its scope ("geltung"), equal to the scope computed from
 *   the source files (scripts/release-geltung.mjs); a missing or deviating scope is a finding
 * - every active record: pruefung "freigegeben", bericht and datum set, hash equal to
 *   contentHash({ id, text, fachgebiete[, geltung] }) (same as erbrechtInhaltHash in src/lib/release/erbrecht-freigabe.ts),
 *   and every subject area of the text released in src/lib/release/islamische-inhalte.json (fachgebiete)
 * Exit 1 on any finding. Usage: node scripts/validate-erbrecht-release.mjs [register.json] [islamische-inhalte.json]
 */
import { readFileSync } from "node:fs";
import { bGeltungen, contentHash, stabil } from "./release-geltung.mjs";
import { mindestBefunde } from "./release-mindest.mjs";

const registerPfad = process.argv[2] ?? "src/lib/release/erbrecht-inhalte.json";
const listePfad = process.argv[3] ?? "src/lib/release/islamische-inhalte.json";
const register = JSON.parse(readFileSync(registerPfad, "utf8"));
const fachgebiete = JSON.parse(readFileSync(listePfad, "utf8")).fachgebiete ?? {};

const hash = (x) => contentHash({ id: x.id, text: x.text, fachgebiete: [...x.fachgebiete], ...(x.geltung ? { geltung: stabil(x.geltung) } : {}) });
const QUELLE = bGeltungen();
const brauchtGeltung = (x) => /^(checkliste|vorlage|hinweis)\./.test(x.id ?? "") || x.kanal === "bestattung-checklisten" || x.kanal === "digitaler-nachlass-vorlagen";
const gesetzt = (v) => typeof v === "string" && v.trim().length > 0;
const befunde = [];
const ids = new Set();
let aktiv = 0;

if (!gesetzt(register.ersatztext)) befunde.push("ersatztext fehlt");
for (const x of register.inhalte ?? []) {
  if (!gesetzt(x.id) || ids.has(x.id)) befunde.push(`id fehlt oder doppelt: ${x.id}`);
  ids.add(x.id);
  if (!gesetzt(x.text)) befunde.push(`${x.id}: text fehlt`);
  if (!Array.isArray(x.fachgebiete) || x.fachgebiete.length === 0 || x.fachgebiete.some((f) => !["religion", "medizin", "recht"].includes(f))) {
    befunde.push(`${x.id}: fachgebiete müssen religion, medizin und/oder recht sein`);
  }
  befunde.push(...mindestBefunde("erbrecht", x.id, x.text, x.fachgebiete));
  if (brauchtGeltung(x)) {
    if (!x.geltung || typeof x.geltung !== "object" || Array.isArray(x.geltung) || Object.keys(x.geltung).length === 0) befunde.push(`${x.id}: geltung (Geltungsbereich) fehlt`);
    else if (!QUELLE.has(x.id)) befunde.push(`${x.id}: kein Eintrag in den Quelldateien bzw. in HINWEIS_GELTUNG (geltung nicht prüfbar)`);
    else if (JSON.stringify(stabil(x.geltung)) !== JSON.stringify(QUELLE.get(x.id))) befunde.push(`${x.id}: geltung weicht von der Quelle ab (Geltungsbereich geändert – neue Freigabe nötig)`);
  }
  const f = x.freigabe;
  if (!f || typeof f !== "object") {
    befunde.push(`${x.id}: freigabe-Eintrag fehlt`);
    continue;
  }
  if (f.aktiv !== true) continue;
  aktiv++;
  if (f.pruefung !== "freigegeben") befunde.push(`${x.id}: aktiv, aber pruefung ist nicht "freigegeben"`);
  if (!gesetzt(f.bericht) || !gesetzt(f.datum)) befunde.push(`${x.id}: aktiv ohne bericht oder datum`);
  if (f.hash !== hash(x)) befunde.push(`${x.id}: Inhalts-Hash passt nicht (Text, Fachgebiete oder Geltungsbereich geändert?) – erwartet ${hash(x)}`);
  for (const g of x.fachgebiete ?? []) if (fachgebiete[g] !== true) befunde.push(`${x.id}: aktiv, aber Fachgebiet ${g} nicht freigegeben`);
}

if (befunde.length) {
  console.error(`Erbrecht-Register: ${befunde.length} Befund(e)`);
  for (const b of befunde) console.error(`- ${b}`);
  process.exit(1);
}
console.log(`Erbrecht-Register: ${ids.size} Texte, ${aktiv} aktiv freigegeben, ohne Befund`);
