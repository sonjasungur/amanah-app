#!/usr/bin/env node
/**
 * Owner 02.12.2026 (Strang D), extended after the Fable check of RC1 (RC-M1, RC-L7): searches the artifacts of a
 * Next.js build that reach the browser for unreviewed inheritance content.
 *
 * Searched, per build directory <dist> (default .next):
 *  - <dist>/static: the browser bundle (.js, .css, .json, .txt, .html, .map);
 *  - <dist>/server/app: the prerendered pages only (.html, .rsc, .body, .meta and *.segments), not the server code.
 * With --dir <directory> a directory is searched as a whole (all the file types above, .js included).
 * Search texts:
 *  - every text of src/lib/release/erbrecht-inhalte.json and every rule text (art "regeltext") of
 *    src/lib/release/islamische-inhalte.json, whatever its length (multi-line texts per line, see teile()). Texts shorter than 30 characters
 *    (norm citations such as "§ 2087 BGB", labels such as "Klärungsbedarf") are searched as whole words only (no
 *    letter or digit directly before or after), so "§ 2087 BGB" does not hit "§ 20870 BGB";
 *  - the step texts and ids of the farāʾiḍ calculator and of the keyword traffic light.
 * The rule-set header that the preparation page receives on purpose, regelwerk {id, version, freigegeben:false}
 * (no rule text), is the only allowed occurrence of the rule-set id; with freigegeben:true it counts as a hit.
 * Contents are decoded first: JS escapes (\xNN, \uNNNN, \u{…}, \", \n, \/), HTML entities (named, &#…; and &#x…;),
 * React text separators (<!-- -->), Unicode NFC.
 *
 * Usage: node scripts/check-erbrecht-bundle.mjs [<dist> …]
 *        node scripts/check-erbrecht-bundle.mjs --dir <directory>
 * Exit 1 on any hit, 2 if a directory is missing. Runs in the image build (Dockerfile, after npm run build);
 * scripts/deploy-preflight.sh requires that step.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REGISTER = path.join(ROOT, "src/lib/release/erbrecht-inhalte.json");

/** Calculator and traffic-light strings that must never reach the browser. */
export const RECHNER = [
  "Ehefrau(en) mit Kindern",
  "Ehefrau(en) ohne Kinder",
  "Ehemann ohne Kinder",
  "Ehemann mit Kindern",
  "Mutter mit Kindern",
  "Vater mit Kindern",
  "ʿAwl",
  "R2-063",
  "sunni-nuclear-family",
  "calculateFaraid",
  "sadaqa-drittel",
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", sect: "§", szlig: "ß", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", ndash: "–", mdash: "—", bdquo: "„", ldquo: "“", rdquo: "”", hellip: "…" };

export function decode(code) {
  return code
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'`/\\])/g, "$1")
    .replace(/\\n/g, "\n")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z]+);/g, (m, n) => (n in ENTITIES ? ENTITIES[n] : m))
    .replace(/<!-- -->/g, "")
    .normalize("NFC");
}

/** The allowed rule-set header (only with freigegeben:false); removed before the search. */
const REGELWERK_KOPF = /regelwerk\W{0,6}\{\W{0,6}id\W{0,6}:\W{0,6}sunni-nuclear-family\W{0,6},\W{0,6}version\W{0,6}:\W{0,6}[0-9.]+\W{0,6},\W{0,6}freigegeben\W{0,6}:\W{0,6}false\W{0,6}\}/g;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const LISTE_C = path.join(ROOT, "src/lib/release/islamische-inhalte.json");

/**
 * Multi-line register texts (B templates and checklists, RC-M3) are searched line by line; a line counts if it has at
 * least 20 characters or a § (short generic lines such as "Standesamt" are no statement and would hit ordinary UI text).
 */
/**
 * Lines of B checklist entries that are neutral labels and stand unchanged in the client UI as well (reviewed, no
 * statement): the source label for open entries (BELEG_LABELS.offen in src/lib/burial/checklists.ts), a who-label of
 * the burial page and the usage line of the letter templates (also in src/lib/vorsorge/digital-letters.ts). Only these
 * exact lines are skipped.
 */
export const NEUTRALE_ZEILEN = new Set(["offen – beim Konsulat/Bestatter erfragen", "Angehörige, Bestatter", "Bitte prüfen, ergänzen und selbst versenden."]);

const teile = (x) => {
  const zeilen = x.text.normalize("NFC").split("\n").map((t) => t.trim()).filter(Boolean);
  if (zeilen.length === 1) return [{ id: x.id, text: zeilen[0] }];
  return zeilen.filter((t) => (t.length >= 20 || t.includes("§")) && !NEUTRALE_ZEILEN.has(t)).map((t) => ({ id: x.id, text: t }));
};

export function suchtexte(registerPfad = REGISTER, listePfad = LISTE_C) {
  const register = JSON.parse(readFileSync(registerPfad, "utf8"));
  const regeltexte = existsSync(listePfad) ? JSON.parse(readFileSync(listePfad, "utf8")).inhalte.filter((x) => x.art === "regeltext" && x.text) : [];
  return [...register.inhalte.flatMap(teile), ...regeltexte.flatMap(teile), ...RECHNER.map((text) => ({ id: "rechner", text }))].map((s) => ({
    ...s,
    wort: s.text.length < 30 ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(s.text)}(?![\\p{L}\\p{N}])`, "u") : null,
  }));
}

export function treffer(inhalt, texte) {
  const code = decode(inhalt).replace(REGELWERK_KOPF, "");
  return texte.filter((s) => (s.wort ? s.wort.test(code) : code.includes(s.text)));
}

const STATIC = /\.(js|mjs|cjs|css|json|txt|html|map)$/;
const VORGERENDERT = /\.(html|rsc|body|meta)$/;
function dateien(d, art) {
  return readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    if (statSync(p).isDirectory()) return dateien(p, art);
    if (art === "static") return STATIC.test(n) ? [p] : [];
    if (art === "app") return VORGERENDERT.test(n) || p.includes(".segments") ? [p] : [];
    return STATIC.test(n) || VORGERENDERT.test(n) || p.includes(".segments") ? [p] : [];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ziele = [];
  if (args[0] === "--dir") {
    if (!args[1]) {
      console.error("--dir braucht ein Verzeichnis");
      process.exit(2);
    }
    ziele.push([args[1], "alles"]);
  } else {
    for (const dist of args.length ? args : [".next"]) ziele.push([path.join(dist, "static"), "static"], [path.join(dist, "server", "app"), "app"]);
  }
  const texte = suchtexte();
  let gesamt = 0;
  for (const [ziel, art] of ziele) {
    if (!existsSync(ziel)) {
      console.error(`Verzeichnis fehlt: ${ziel}`);
      process.exit(2);
    }
    const liste = dateien(ziel, art);
    const funde = [];
    for (const f of liste) for (const s of treffer(readFileSync(f, "utf8"), texte)) funde.push(`${f}: ${s.id}: ${s.text.slice(0, 60)}`);
    console.log(`${ziel} (${art}): ${liste.length} Dateien, ${texte.length} Suchtexte, ${funde.length} Treffer`);
    for (const t of funde) console.log(`  ${t}`);
    gesamt += funde.length;
  }
  process.exit(gesamt ? 1 : 0);
}
