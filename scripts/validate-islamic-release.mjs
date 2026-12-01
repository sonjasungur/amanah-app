#!/usr/bin/env node
/**
 * Fable Strang C M1: content check of the editorial release of Islamic content, run by deploy-preflight.sh and by
 * validate-release.mjs. Exit code 1 on any finding. What it checks for every ACTIVE entry of
 * src/lib/release/islamische-inhalte.json:
 * - both reports, date, check state "redaktionell_quellengeprueft", a content hash (32 hex);
 * - subject areas: present (empty = all three), at least the areas derived from the content
 *   (fachgebieteAbgeleitet, kept in step with the content by a test), each switched on in "fachgebiete" and documented
 *   by the owner in docs/release/freigaben.json (religion-redaktionell, medizin, recht);
 * - hard blocks (src/lib/release/sperren.json): no blocked article is active.
 * That the hash matches the delivered content is checked by the test suite (release-integrity in fast-c-wissen) and
 * again at runtime (a mismatch is never delivered).
 *
 * Usage: node scripts/validate-islamic-release.mjs [--list <json>] [--freigaben <json>] [--sperren <json>]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : join(root, fallback);
};
const list = JSON.parse(readFileSync(arg("--list", "src/lib/release/islamische-inhalte.json"), "utf8"));
const sperren = JSON.parse(readFileSync(arg("--sperren", "src/lib/release/sperren.json"), "utf8"));
let freigaben = [];
try {
  freigaben = JSON.parse(readFileSync(arg("--freigaben", "docs/release/freigaben.json"), "utf8")).freigaben ?? [];
} catch {
  freigaben = [];
}

const AREA_ENTRY = { religion: "religion-redaktionell", medizin: "medizin", recht: "recht" };
const ALL = ["religion", "medizin", "recht"];
const documented = (id) => {
  const f = freigaben.find((x) => x.id === id);
  return Boolean(f?.status === "freigegeben" && f.pruefer?.trim() && f.datum?.trim() && f.dokument?.trim());
};
const areasOn = list.fachgebiete ?? {};
const findings = [];

for (const [area, on] of Object.entries(areasOn)) {
  if (on === true && !documented(AREA_ENTRY[area])) findings.push(`Fachgebiet ${area} eingeschaltet, Owner-Eintrag ${AREA_ENTRY[area]} fehlt in freigaben.json`);
}
const active = (list.inhalte ?? []).filter((r) => r.aktiv === true);
for (const r of active) {
  const who = `${r.art} ${r.id}`;
  if (r.pruefung !== "redaktionell_quellengeprueft") findings.push(`${who}: Prüfstand nicht redaktionell_quellengeprueft`);
  if (!r.opusBericht?.trim() || !r.fableBericht?.trim() || !r.datum?.trim()) findings.push(`${who}: Opus-/Fable-Bericht oder Datum fehlt`);
  if (!/^[0-9a-f]{32}$/.test(r.hash ?? "")) findings.push(`${who}: Inhalts-Hash fehlt oder ungültig`);
  const areas = r.fachgebiete?.length ? r.fachgebiete : ALL;
  for (const a of r.fachgebieteAbgeleitet ?? []) if (!areas.includes(a)) findings.push(`${who}: Fachgebiet ${a} fehlt in der Markierung (aus dem Inhalt abgeleitet)`);
  for (const a of areas) if (areasOn[a] !== true || !documented(AREA_ENTRY[a])) findings.push(`${who}: Fachgebiet ${a} nicht freigegeben`);
  if (r.art === "artikel" && (sperren.artikel ?? []).includes(r.id)) findings.push(`${who}: hart gesperrter Artikel (sperren.json)`);
}

if (findings.length) {
  for (const f of findings) console.error(`✗ ${f}`);
  process.exit(1);
}
console.log(`✓ Islamische Inhaltsfreigabe: ${active.length} aktive Einträge geprüft, keine Befunde`);
