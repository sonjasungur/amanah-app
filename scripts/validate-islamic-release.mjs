#!/usr/bin/env node
/**
 * Fable Strang C M1: content check of the editorial release of Islamic content, run by deploy-preflight.sh and by
 * validate-release.mjs. Exit code 1 on any finding. What it checks for every ACTIVE entry of
 * src/lib/release/islamische-inhalte.json:
 * - both reports, date, check state "redaktionell_quellengeprueft", a content hash (32 hex);
 * - subject areas: present (empty = all three); the script derives the areas itself from the stored content
 *   (keywords in src/lib/release/stichwoerter.json, withheld statements left out) and requires both "fachgebiete" and
 *   "fachgebieteAbgeleitet" to contain them (R2: shortening both marks does not pass); each area switched on in
 *   "fachgebiete" and documented by the owner in docs/release/freigaben.json (religion-redaktionell, medizin, recht);
 * - rule texts (art "regeltext", RC-N2): the hash must equal contentHash({ id, text, status, fachgebiete, geltung }) of
 *   the list entry (same as regelHash in src/lib/release/b-inhalte.ts), so changed wording, status, subject areas or
 *   place void the release;
 * - rule texts, active or not (RC-N9): at least the minimum subject areas fixed outside the list
 *   (scripts/release-mindest.mjs); an id without a fixed minimum is a finding;
 * - hard blocks (src/lib/release/sperren.json): no blocked article is active.
 * That the hash matches the delivered content is checked by the test suite (release-integrity in fast-c-wissen) and
 * again at runtime (a mismatch is never delivered).
 *
 * Usage: node scripts/validate-islamic-release.mjs [--list <json>] [--freigaben <json>] [--sperren <json>] [--print-derived]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contentHash } from "./release-geltung.mjs";
import { mindestBefunde } from "./release-mindest.mjs";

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

// ---- R2: derive the subject areas from the stored content (same keywords as src/lib/release/content-areas.ts) ----
const terms = JSON.parse(readFileSync(join(root, "src/lib/release/stichwoerter.json"), "utf8"));
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((t) => (t.endsWith("*") ? `${esc(t.slice(0, -1))}\\p{L}*` : esc(t))).join("|")})(?![\\p{L}\\p{N}])`, "iu");
const MED = pattern(terms.medizin);
const LAW = pattern(terms.recht);
const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));
const cut = (text, mark) => {
  if (!text || mark?.withheld) return "";
  let t = text;
  for (const p of mark?.withheldParts ?? []) t = t.split(p.text).join("");
  return t;
};
function derivedArticleAreas() {
  const dir = "src/modules/islamic-knowledge/full-articles";
  const p26 = readJson(`${dir}/p26-articles.json`);
  const p27 = readJson(`${dir}/p27-articles.json`);
  const meta = readJson(`${dir}/p27-meta.json`).articles;
  const rewritten = new Set(p27.articles.map((a) => a.id));
  const articles = [
    ...p26.articles.filter((a) => !rewritten.has(a.id)).map((a) => ({ ...a, ...(meta[a.id] ?? {}), withheldFields: { ...(a.withheldFields ?? {}), ...(meta[a.id]?.withheldFields ?? {}) } })),
    ...p27.articles,
    p27.einstieg,
  ];
  const out = {};
  for (const a of articles) {
    const wf = a.withheldFields ?? {};
    const texts = [
      a.title,
      ...["summary", "readerQuestion", "leadAnswer", "nextStep", "differingOpinions"].map((k) => cut(a[k], wf[k])),
      ...a.sections.flatMap((s) => [s.title, ...s.paragraphs.map((p) => cut(p.text, p))]),
      ...(a.faq ?? []).flatMap((f, i) => (f.withheld ? [] : [cut(f.question, wf[`faq.${i}.question`]), cut(f.answer, wf[`faq.${i}.answer`])])),
      ...(a.topics ?? []).flatMap((t) => [t.title, t.withoutRegulation, t.nextStep]),
    ].join(" \n ");
    const areas = ["religion"];
    if (MED.test(texts)) areas.push("medizin");
    if (LAW.test(texts) || (a.sources?.law ?? []).length || a.sections.some((s) => s.paragraphs.some((p) => p.kind === "recht" && !p.withheld))) areas.push("recht");
    out[`artikel:${a.id}`] = areas;
  }
  return out;
}
function derivedHelpAreas() {
  const dir = "src/lib/help/content";
  const janazah = readJson(`${dir}/hilfetexte-janazah.json`);
  const krankheit = readJson(`${dir}/hilfetexte-krankheit.json`);
  const overlay = readJson(`${dir}/korrekturen-quellenpruefung-20261201.json`);
  const raw = {};
  for (const [id, f] of Object.entries(janazah.felder)) {
    const h = f.hilfebaustein;
    if (h) raw[id] = { begriff: h.begriff, vorgabe: h.islamischeVorgabe, auffassungen: h.auffassungen, spielraum: h.spielraum, entscheidung: h.wasDuEntscheidest, fachauskunft: h.fachauskunft, quellen: (h.quellen ?? []).map((q) => q.stelle) };
  }
  for (const f of krankheit.felder) raw[f.id] = { begriff: f.begriff, vorgabe: f.islamischeGrundlagen, auffassungen: f.auffassungen, entscheidung: f.wasDuEntscheidest, hinweis: f.hinweis, beispiele: f.beispiele ?? [], quellen: (f.quellen ?? []).map((q) => q.titel) };
  const out = {};
  for (const [id, e] of Object.entries(raw)) {
    const o = overlay.felder[id] ?? {};
    const parts = { ...e };
    for (const [teil, r] of Object.entries(o.replace ?? {})) if (parts[teil] === r.old) parts[teil] = r.new;
    for (const w of o.withheld ?? []) parts[w.teil] = "";
    for (const w of o.withheldParts ?? []) if (parts[w.teil]) parts[w.teil] = parts[w.teil].split(w.text).join("");
    const dropped = new Set((o.quellenWithheld ?? []).map((q) => q.text));
    const quellen = [...(parts.quellen ?? []).filter((q) => !dropped.has(q)), ...(o.quellenAdd ?? []).map((q) => q.text)];
    const text = [parts.begriff, parts.vorgabe, parts.auffassungen, parts.spielraum, parts.entscheidung, parts.fachauskunft, parts.hinweis, ...(parts.beispiele ?? []), ...quellen].filter(Boolean).join(" \n ");
    const areas = [];
    if (MED.test(text)) areas.push("medizin");
    if (LAW.test(text)) areas.push("recht");
    out[`hilfetext:${id}`] = areas;
  }
  return out;
}
const DERIVED = { ...derivedArticleAreas(), ...derivedHelpAreas() };
if (process.argv.includes("--print-derived")) {
  console.log(JSON.stringify(DERIVED));
  process.exit(0);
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
// RC-N9: rule texts, active or not, carry at least the minimum subject areas fixed outside the list.
for (const r of list.inhalte ?? []) {
  if (r.art === "regeltext") findings.push(...mindestBefunde("regeltext", r.id, r.text, r.fachgebiete?.length ? r.fachgebiete : ALL).map((b) => `regeltext ${b}`));
}
for (const r of active) {
  const who = `${r.art} ${r.id}`;
  if (r.pruefung !== "redaktionell_quellengeprueft") findings.push(`${who}: Prüfstand nicht redaktionell_quellengeprueft`);
  if (!r.opusBericht?.trim() || !r.fableBericht?.trim() || !r.datum?.trim()) findings.push(`${who}: Opus-/Fable-Bericht oder Datum fehlt`);
  if (!/^[0-9a-f]{32}$/.test(r.hash ?? "")) findings.push(`${who}: Inhalts-Hash fehlt oder ungültig`);
  const areas = r.fachgebiete?.length ? r.fachgebiete : ALL;
  for (const a of r.fachgebieteAbgeleitet ?? []) if (!areas.includes(a)) findings.push(`${who}: Fachgebiet ${a} fehlt in der Markierung (aus dem Inhalt abgeleitet)`);
  // R2: the script's own derivation; both marks must contain it.
  for (const a of DERIVED[`${r.art}:${r.id}`] ?? []) {
    if (!areas.includes(a)) findings.push(`${who}: Fachgebiet ${a} fehlt in der Markierung (vom Prüfskript aus dem Inhalt abgeleitet)`);
    if (!(r.fachgebieteAbgeleitet ?? []).includes(a)) findings.push(`${who}: Fachgebiet ${a} fehlt in fachgebieteAbgeleitet (vom Prüfskript aus dem Inhalt abgeleitet)`);
  }
  for (const a of areas) if (areasOn[a] !== true || !documented(AREA_ENTRY[a])) findings.push(`${who}: Fachgebiet ${a} nicht freigegeben`);
  if (r.art === "regeltext") {
    if (typeof r.geltung !== "string" || !r.geltung.trim()) findings.push(`${who}: geltung (Ort der Anzeige) fehlt`);
    const erwartet = contentHash({ id: r.id, text: r.text, status: r.status, fachgebiete: [...(r.fachgebiete ?? [])], geltung: r.geltung });
    if (r.hash !== erwartet) findings.push(`${who}: Inhalts-Hash passt nicht (Text, Status, Fachgebiete oder Ort geändert?) – erwartet ${erwartet}`);
  }
  if (r.art === "artikel" && (sperren.artikel ?? []).includes(r.id)) findings.push(`${who}: hart gesperrter Artikel (sperren.json)`);
}

if (findings.length) {
  for (const f of findings) console.error(`✗ ${f}`);
  process.exit(1);
}
console.log(`✓ Islamische Inhaltsfreigabe: ${active.length} aktive Einträge geprüft, keine Befunde`);
