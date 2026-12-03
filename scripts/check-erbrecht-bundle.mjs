#!/usr/bin/env node
/**
 * Owner 02.12.2026 (Strang D), extended after the Fable check of RC1 (RC-M1, RC-L7): searches the artifacts of a
 * Next.js build that reach the browser for unreviewed inheritance content.
 *
 * Searched, per build directory <dist> (default .next):
 *  - <dist>/static: the browser bundle (.js, .css, .json, .txt, .html, .map, .svg, .xml, .webmanifest, .md, .csv);
 *  - <dist>/server/app: the prerendered pages only (.html, .rsc, .body, .meta, .xml and *.segments), not the server code;
 *  - <dist>/server/pages, if present: prerendered pages (.html, .json), e.g. 404.html;
 * and once the public directory (text files; --public <directory> overrides the repository's public/).
 * With --dir <directory> only that directory is searched as a whole (all the file types above, .js included).
 * Search texts:
 *  - every text of src/lib/release/erbrecht-inhalte.json and every rule text (art "regeltext") of
 *    src/lib/release/islamische-inhalte.json, whatever its length (multi-line texts per line, see teile()). Texts shorter than 30 characters
 *    (norm citations such as "§ 2087 BGB", labels such as "Klärungsbedarf") are searched as whole words only (no
 *    letter or digit directly before or after), so "§ 2087 BGB" does not hit "§ 20870 BGB";
 *  - the step texts and ids of the farāʾiḍ calculator and of the keyword traffic light.
 * The rule-set header that the preparation page receives on purpose, regelwerk {id, version, freigegeben:false}
 * (no rule text), is the only allowed occurrence of the rule-set id; with freigegeben:true it counts as a hit.
 * Contents are decoded first: JS escapes (\xNN, \uNNNN, \u{…}, also doubly escaped; \", \n, \t, \/), HTML entities
 * (common named ones, &#…; and &#x…;), React text separators (<!-- -->). Content and search texts are then normalised
 * the same way (RC-N4): Unicode NFC, soft hyphens and zero-width characters removed, every run of white space
 * (line breaks, non-breaking and narrow spaces) as one space, lower case.
 * Not found by design (word-for-word method): paraphrases, partial quotes, sentences split by placeholders,
 * concatenation or inline elements, Base64 and binary files (PDF, images).
 *
 * Usage: node scripts/check-erbrecht-bundle.mjs [--public <directory>] [<dist> …]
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

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", sect: "§", szlig: "ß", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", ndash: "–", mdash: "—", bdquo: "„", ldquo: "“", rdquo: "”", hellip: "…", sbquo: "‚", lsquo: "‘", rsquo: "’", laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", thinsp: " ", ensp: " ", emsp: " ", hairsp: " ", zwj: "", zwnj: "", middot: "·", bull: "•", deg: "°", euro: "€", frac12: "½", frac13: "⅓", frac14: "¼", times: "×", divide: "÷", rarr: "→", eacute: "é", agrave: "à", ccedil: "ç" };

export function decode(code) {
  return code
    .replace(/\\+u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\\+u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\+x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\+(["'`/])/g, "$1")
    .replace(/\\+[ntr]/g, " ")
    .replace(/\\\\/g, "\\")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, n) => (Object.hasOwn(ENTITIES, n) ? ENTITIES[n] : m))
    .replace(/<!--\s*-->/g, "");
}

/** The form in which content and search texts are compared (RC-N4). */
export const normalisiere = (s) => s.normalize("NFC").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "").replace(/\s+/g, " ").toLowerCase();

/** The allowed rule-set header (only with freigegeben:false); removed before the search. */
const REGELWERK_KOPF = /regelwerk\W{0,6}\{\W{0,6}id\W{0,6}:\W{0,6}sunni-nuclear-family\W{0,6},\W{0,6}version\W{0,6}:\W{0,6}[0-9.]+\W{0,6},\W{0,6}freigegeben\W{0,6}:\W{0,6}false\W{0,6}\}/g;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const LISTE_C = path.join(ROOT, "src/lib/release/islamische-inhalte.json");

/**
 * Lines of B checklist entries that are neutral (no statement) and would hit ordinary client text; only these exact
 * lines are skipped (reasons corrected after RC-N7):
 *  - "offen – beim Konsulat/Bestatter erfragen": also the client label for open entries (BELEG_LABELS.offen in
 *    src/lib/burial/checklists.ts);
 *  - "Angehörige, Bestatter": a "who" line of checklist entries, no client label of its own; being a short text it is
 *    searched as words and occurs inside the neutral sentence "… Angehörige, Bestatter und Behörden …" of
 *    src/lib/vorsorge/burial-decision.ts.
 */
export const NEUTRALE_ZEILEN = new Set(["offen – beim Konsulat/Bestatter erfragen", "Angehörige, Bestatter"]);

/**
 * Multi-line register texts (B templates and checklists, RC-M3) are searched line by line; a line counts if it has at
 * least 20 characters or a § (short generic lines such as "Standesamt" are no statement and would hit ordinary UI text).
 */

const teile = (x) => {
  const zeilen = x.text.normalize("NFC").split("\n").map((t) => t.trim()).filter(Boolean);
  if (zeilen.length === 1) return [{ id: x.id, text: zeilen[0] }];
  return zeilen.filter((t) => (t.length >= 20 || t.includes("§")) && !NEUTRALE_ZEILEN.has(t)).map((t) => ({ id: x.id, text: t }));
};

export function suchtexte(registerPfad = REGISTER, listePfad = LISTE_C) {
  const register = JSON.parse(readFileSync(registerPfad, "utf8"));
  const regeltexte = existsSync(listePfad) ? JSON.parse(readFileSync(listePfad, "utf8")).inhalte.filter((x) => x.art === "regeltext" && x.text) : [];
  return [...register.inhalte.flatMap(teile), ...regeltexte.flatMap(teile), ...RECHNER.map((text) => ({ id: "rechner", text }))].map((s) => {
    const norm = normalisiere(s.text);
    return { ...s, norm, wort: s.text.length < 30 ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(norm)}(?![\\p{L}\\p{N}])`, "u") : null };
  });
}

export function treffer(inhalt, texte) {
  const code = normalisiere(decode(inhalt).replace(REGELWERK_KOPF, ""));
  return texte.filter((s) => (s.wort ? s.wort.test(code) : code.includes(s.norm)));
}

const STATIC = /\.(js|mjs|cjs|css|json|txt|html|htm|map|svg|xml|webmanifest|md|csv)$/;
const VORGERENDERT = /\.(html|rsc|body|meta|xml)$/;
const SEITEN = /\.(html|json)$/;
function dateien(d, art) {
  return readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    if (statSync(p).isDirectory()) return dateien(p, art);
    if (art === "static" || art === "public") return STATIC.test(n) ? [p] : [];
    if (art === "app") return VORGERENDERT.test(n) || p.includes(".segments") ? [p] : [];
    // server/pages: prerendered output only; .nft.json lists traced server files, no page content.
    if (art === "pages") return SEITEN.test(n) && !n.endsWith(".nft.json") ? [p] : [];
    return STATIC.test(n) || VORGERENDERT.test(n) || p.includes(".segments") ? [p] : [];
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ziele = [];
  const wert = (i, name) => {
    if (!args[i]) {
      console.error(`${name} braucht ein Verzeichnis`);
      process.exit(2);
    }
    return args[i];
  };
  if (args[0] === "--dir") ziele.push([wert(1, "--dir"), "alles"]);
  else {
    let oeffentlich = path.join(ROOT, "public");
    if (args[0] === "--public") {
      oeffentlich = wert(1, "--public");
      args.splice(0, 2);
    }
    for (const dist of args.length ? args : [".next"]) {
      ziele.push([path.join(dist, "static"), "static"], [path.join(dist, "server", "app"), "app"]);
      const seiten = path.join(dist, "server", "pages");
      if (existsSync(seiten)) ziele.push([seiten, "pages"]);
    }
    ziele.push([oeffentlich, "public"]);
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
