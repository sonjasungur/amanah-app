#!/usr/bin/env node
/**
 * AB-4 (Owner 02.12.2026): structural completeness of the inheritance register.
 * Every user-facing text in the testament and inheritance channels either comes from the register
 * (src/lib/release/erbrecht-inhalte.json, delivered by the server after its release) or stands in the explicit list
 * of neutral texts (src/__tests__/fixtures/erbrecht-texte-neutral.json: questions, usage hints, labels, messages).
 * src/__tests__/erbrecht-freigabe.test.tsx fails on any new unclassified text.
 *
 * Usage: node scripts/testing/erbrecht-texte.mjs            lists unclassified texts (exit 1 if any)
 *        node scripts/testing/erbrecht-texte.mjs --schreiben  writes the current texts into the list (owner/reviewer
 *                                                             step after checking that each new text is neutral)
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const LISTE = path.join(ROOT, "src/__tests__/fixtures/erbrecht-texte-neutral.json");

/**
 * The channels. Not listed, with reason: src/lib/inheritance/{calculate,rulesets,review-cases,fraction,types}.ts and
 * the locked comparison module of R4 (server-only, released as a whole only with the scholar review of the rule set),
 * knowledge centre and help texts (Strang C, released per text with hash in islamische-inhalte.json).
 */
export const KANAELE = [
  "src/app/dashboard/testament",
  "src/components/testament",
  "src/lib/testament",
  "src/lib/domain/validation.ts",
  "src/lib/release/abruf-meldung.ts",
  "src/lib/release/erbrecht-ampel.ts",
  "src/lib/inheritance/modellrechnung.ts",
  "src/lib/server/gesperrte-anfrage.ts",
  // fast/b, shown on /dashboard/testament and in the preparation (Integration RC1)
  "src/lib/vorsorge/estate.ts",
  "src/components/vorsorge/estate-summary.tsx",
];

function dateien(p) {
  const abs = path.join(ROOT, p);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [p];
  return readdirSync(abs).flatMap((n) => dateien(path.join(p, n)));
}

export function kanalDateien() {
  return KANAELE.flatMap(dateien).filter((f) => /\.(ts|tsx)$/.test(f)).sort();
}

/**
 * User-facing texts of a source file: string literals, template literals (placeholders as ${}) and JSX text with at
 * least two words and a sign of human language (capital letter, umlaut, ß, question mark or quotes). Comments are
 * dropped; class names, test ids and import paths have none of these signs.
 */
export function extrahiereTexte(code) {
  const ohneKommentare = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
  const out = new Set();
  const nimm = (t) => {
    const x = t.replace(/\s+/g, " ").trim();
    if (x.split(" ").length >= 2 && /[A-ZÄÖÜäöüß?„“…]/.test(x) && /[a-zäöüß]/.test(x)) out.add(x);
  };
  for (const m of ohneKommentare.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) nimm(m[1]);
  for (const m of ohneKommentare.matchAll(/`((?:[^`\\]|\\.)*)`/g)) nimm(m[1].replace(/\$\{[^}]*\}/g, "${}"));
  // JSX text; generic type arguments and code between > and < (useState<…>, =>) are not text.
  for (const m of ohneKommentare.matchAll(/>([^<>{}]+)</g)) if (!/[;=()&|]/.test(m[1])) nimm(m[1]);
  return [...out];
}

export function aktuelleTexte() {
  return Object.fromEntries(kanalDateien().map((f) => [f, extrahiereTexte(readFileSync(path.join(ROOT, f), "utf8")).sort()]));
}

export function unklassifiziert() {
  const liste = existsSync(LISTE) ? JSON.parse(readFileSync(LISTE, "utf8")).texte : {};
  const funde = [];
  for (const [f, texte] of Object.entries(aktuelleTexte())) {
    const bekannt = new Set(liste[f] ?? []);
    for (const t of texte) if (!bekannt.has(t)) funde.push(`${f}: ${t}`);
  }
  return funde;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--schreiben")) {
    const daten = {
      _hinweis:
        "AB-4 (Owner 02.12.2026): als neutral klassifizierte Texte der Testament- und Erbrechtskanäle (Fragen, Bedienhinweise, Beschriftungen, Meldungen; keine fachliche Aussage). Klassifiziert von Strang D (Agent), zur Bestätigung in der Fable-Prüfung. Jeder neue Text muss entweder ins Register (src/lib/release/erbrecht-inhalte.json) oder nach Prüfung hier hinein (node scripts/testing/erbrecht-texte.mjs --schreiben).",
      texte: aktuelleTexte(),
    };
    writeFileSync(LISTE, JSON.stringify(daten, null, 2) + "\n");
    console.log(`${Object.values(daten.texte).flat().length} Texte in ${LISTE}`);
  } else {
    const funde = unklassifiziert();
    for (const f of funde) console.log(f);
    console.log(`${funde.length} unklassifizierte Texte`);
    process.exit(funde.length ? 1 : 0);
  }
}
