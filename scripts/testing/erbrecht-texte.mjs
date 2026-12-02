#!/usr/bin/env node
/**
 * AB-4 (Owner 02.12.2026), hardened after the Fable check of RC1 (RC-M2, RC-L4): structural completeness of the
 * inheritance register. Every user-facing text in the testament and inheritance channels either comes from the register
 * (src/lib/release/erbrecht-inhalte.json, delivered by the server after its release) or stands in the explicit list of
 * neutral texts (src/__tests__/fixtures/erbrecht-texte-neutral.json: questions, usage hints, labels, messages).
 * src/__tests__/erbrecht-freigabe.test.tsx fails on any new unclassified text.
 *
 * The texts are read with the TypeScript compiler API (syntax tree, no new dependency): string literals in single or
 * double quotes, template literals (placeholders as ${}, nested templates as their own texts), JSX text (also next to
 * {expressions} and with brackets, §, &, =), any script (Arabic included), single words in visible places.
 *
 * Rule for the list (Fable RC-M2): every change needs a review of its diff. --schreiben prints the added and removed
 * texts; a text with any legal or religious statement belongs in the register (locked), never in the list. If in
 * doubt: register.
 *
 * Usage: node scripts/testing/erbrecht-texte.mjs            lists unclassified texts (exit 1 if any)
 *        node scripts/testing/erbrecht-texte.mjs --schreiben  writes the current texts into the list and prints the diff
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const LISTE = path.join(ROOT, "src/__tests__/fixtures/erbrecht-texte-neutral.json");

/**
 * The channels; "datei#Name" limits a file to the declaration Name. Not listed, with reason:
 * src/lib/inheritance/{calculate,rulesets,review-cases,fraction,types}.ts and the locked comparison module of R4
 * (server-only, released as a whole only with the scholar review of the rule set), knowledge centre and help texts
 * (Strang C, released per text with hash in islamische-inhalte.json).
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
  // Fable RC-M2: further texts on the testament pages
  "src/lib/modules/fields.ts#inheritanceFields",
  "src/lib/content/module-texts.ts",
  "src/components/ui/disclaimer.tsx",
  "src/lib/vorsorge/janazah-wishes.ts#SCHOOL_LABELS",
  // RC-M3 (Owner 02.12.2026): client parts around the B contents (neutral stand-ins, labels); the contents themselves
  // are in the registers and come only from the server.
  "src/components/vorsorge/rule-info.tsx",
  "src/components/vorsorge/burial-decision-editor.tsx#BurialChecklist",
  "src/components/vorsorge/digital-letter.tsx",
  "src/lib/burial/checklists.ts",
];

function dateien(p) {
  const abs = path.join(ROOT, p);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [p];
  return readdirSync(abs).flatMap((n) => dateien(path.join(p, n)));
}

/** [file, declaration name or null] for every channel file. */
export function kanalDateien() {
  return KANAELE.flatMap((k) => {
    const [p, name] = k.split("#");
    return dateien(p)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => [f, name ?? null]);
  }).sort((a, b) => (a[0] + (a[1] ?? "")).localeCompare(b[0] + (b[1] ?? "")));
}
const schluessel = ([f, name]) => (name ? `${f}#${name}` : f);

/** Attributes and properties whose string values are technical, not text for people. */
const TECHNISCHE_ATTRIBUTE = new Set(["className", "data-testid", "testId", "id", "key", "href", "type", "role", "htmlFor", "name", "variant", "size", "inputMode", "autoComplete", "rel", "target", "method", "src", "as", "lang", "dir", "mode", "pattern", "step", "min", "max", "form", "aria-hidden", "aria-live", "aria-current", "aria-describedby", "aria-labelledby", "aria-controls", "aria-invalid", "aria-expanded", "data-state", "loading", "sizes", "fill", "stroke", "viewBox", "d"]);
const TECHNISCHE_SCHLUESSEL = new Set(["value", "id", "field", "part", "type", "kind", "key", "href", "testId", "icon", "variant", "size", "status", "art", "kanal", "path", "route", "url", "section", "area", "subtopicId", "className", "modulePath", "moduleId", "fieldId", "helpId", "headers", "method", "cache"]);
/** Properties and attributes that carry text for people even as a single lower-case word. */
const SICHTBAR = new Set(["label", "question", "helpText", "title", "text", "description", "intro", "summary", "hint", "message", "notice", "error", "warning", "placeholder", "aria-label", "alt", "cta", "fehler", "meldung", "hinweis", "note"]);

const nameVon = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isPrivateIdentifier(n)) ? n.text : n && ts.isJsxNamespacedName?.(n) ? `${n.namespace.text}:${n.name.text}` : undefined);

/** Technical by its place in the tree (imports, types, class names, comparisons, keys, technical properties). */
function technisch(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p) || ts.isLiteralTypeNode(p) || ts.isImportTypeNode?.(p)) return true;
  if (ts.isCallExpression(p) && (p.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(p.expression) && ["require", "cn", "clsx"].includes(p.expression.text)))) return true;
  if (ts.isJsxAttribute(p)) return TECHNISCHE_ATTRIBUTE.has(nameVon(p.name) ?? "");
  if (ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent)) return TECHNISCHE_ATTRIBUTE.has(nameVon(p.parent.name) ?? "");
  if (ts.isPropertyAssignment(p) && p.name === node) return true; // object key
  if (ts.isPropertyAssignment(p) && p.initializer === node) return TECHNISCHE_SCHLUESSEL.has(nameVon(p.name) ?? "") && !SICHTBAR.has(nameVon(p.name) ?? "");
  if (ts.isElementAccessExpression(p) && p.argumentExpression === node) return true;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword].includes(p.operatorToken.kind)) return true;
  if (ts.isCaseClause(p)) return true;
  if (ts.isExpressionStatement(p) && /^use (client|server)$/.test(node.text ?? "")) return true;
  return false;
}

const sichtbarerOrt = (node) => {
  const p = node.parent;
  if (!p) return false;
  if (ts.isJsxAttribute(p)) return SICHTBAR.has(nameVon(p.name) ?? "");
  if (ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent)) return SICHTBAR.has(nameVon(p.parent.name) ?? "");
  if (ts.isPropertyAssignment(p) && p.initializer === node) return SICHTBAR.has(nameVon(p.name) ?? "");
  return false;
};

/** A single lower-case token without visible context (enum values, ids, CSS classes) is technical. */
const TOKEN = /^[\p{Ll}0-9_\-:./@#%[\]]+$/u;
const KLASSEN = (t) => t.split(/\s+/).every((w) => /^[a-z0-9\-:/[\].%!@#()&>_]+$/.test(w)) && /[-:]/.test(t);
/** Identifiers and codes that are never text for people, wherever they stand: camelCase names, locales. */
const BEZEICHNER = (t) => /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(t) || /^[a-z]{2}-[A-Z]{2}$/.test(t);

function vorlage(node) {
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return node.head.text + node.templateSpans.map((s) => "${}" + s.literal.text).join("");
}

/**
 * User-facing texts of a source file (or of one top-level declaration). Anything with a letter of any script counts,
 * except where the tree says it is technical; a single lower-case token counts only in a visible place.
 */
export function extrahiereTexte(code, { datei = "x.tsx", nur = null } = {}) {
  const quelle = ts.createSourceFile(datei, code, ts.ScriptTarget.Latest, true, datei.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = new Set();
  const nimm = (roh, node, jsx = false) => {
    const t = roh.replace(/\s+/g, " ").trim();
    if (!t || !/\p{L}/u.test(t)) return;
    if (!jsx && technisch(node)) return;
    if (!jsx && (BEZEICHNER(t) || KLASSEN(t))) return;
    // Paths, file names and test ids built from templates ("/api/x?${}", "${}-restricted", "${}.txt").
    const ohne = t.replace(/\$\{\}/g, "");
    if (!jsx && t.includes("${}") && (TOKEN.test(ohne) || /^\/[^\s]*$/.test(ohne))) return;
    if (!jsx && !sichtbarerOrt(node) && (TOKEN.test(t) || KLASSEN(t))) return;
    out.add(t);
  };
  const besuche = (node) => {
    if (ts.isStringLiteral(node)) nimm(node.text, node);
    else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) nimm(vorlage(node), node);
    else if (ts.isJsxText(node)) nimm(node.text, node, true);
    ts.forEachChild(node, besuche);
  };
  if (nur) {
    for (const st of quelle.statements) {
      if (ts.isVariableStatement(st) && st.declarationList.declarations.some((d) => nameVon(d.name) === nur)) besuche(st);
      else if ((ts.isFunctionDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) && st.name?.text === nur) besuche(st);
    }
  } else besuche(quelle);
  return [...out].sort();
}

export function aktuelleTexte() {
  return Object.fromEntries(kanalDateien().map(([f, name]) => [schluessel([f, name]), extrahiereTexte(readFileSync(path.join(ROOT, f), "utf8"), { datei: f, nur: name })]));
}

/** Findings for given texts against a list (pure, for the self-test). */
export function pruefe(texteJeKanal, liste) {
  const funde = [];
  for (const [k, texte] of Object.entries(texteJeKanal)) {
    const bekannt = new Set(liste[k] ?? []);
    for (const t of texte) if (!bekannt.has(t)) funde.push(`${k}: ${t}`);
  }
  return funde;
}

export function unklassifiziert() {
  const liste = existsSync(LISTE) ? JSON.parse(readFileSync(LISTE, "utf8")).texte : {};
  return pruefe(aktuelleTexte(), liste);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--schreiben")) {
    const alt = existsSync(LISTE) ? JSON.parse(readFileSync(LISTE, "utf8")).texte : {};
    const neu = aktuelleTexte();
    const flach = (x) => new Set(Object.entries(x).flatMap(([k, v]) => v.map((t) => `${k}: ${t}`)));
    const [a, n] = [flach(alt), flach(neu)];
    for (const t of n) if (!a.has(t)) console.log(`+ ${t}`);
    for (const t of a) if (!n.has(t)) console.log(`- ${t}`);
    const daten = {
      _hinweis:
        "AB-4 (Owner 02.12.2026), Extraktor gehärtet nach Fable RC-M2: als neutral eingestufte Texte der Testament- und Erbrechtskanäle (Fragen, Bedienhinweise, Beschriftungen, Meldungen; keine fachliche Aussage). Eingestuft von Strang D (Agent); Stand d8e8bc8 von Fable bestätigt (278 Texte), Erweiterung RC1-Fix zur Bestätigung. Jede Änderung braucht eine Durchsicht des Diffs (node scripts/testing/erbrecht-texte.mjs --schreiben zeigt ihn); bei Zweifel ins Register (src/lib/release/erbrecht-inhalte.json), nicht hierher.",
      texte: neu,
    };
    writeFileSync(LISTE, JSON.stringify(daten, null, 2) + "\n");
    console.log(`${Object.values(neu).flat().length} Texte in ${LISTE}`);
  } else {
    const funde = unklassifiziert();
    for (const f of funde) console.log(f);
    console.log(`${funde.length} unklassifizierte Texte`);
    process.exit(funde.length ? 1 : 0);
  }
}
