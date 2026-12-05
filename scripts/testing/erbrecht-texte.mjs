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
  // RC-N3: the whole burial form, not only the checklist.
  "src/components/vorsorge/burial-decision-editor.tsx",
  "src/components/vorsorge/digital-letter.tsx",
  "src/lib/burial/checklists.ts",
  // RC-N5: text modules that channels import.
  "src/lib/modules/config.ts",
  "src/lib/vorsorge/medical-wishes.ts",
  "src/lib/vorsorge/documents.ts",
  "src/lib/vorsorge/labels.ts",
  "src/components/print/asset-print-view.tsx",
  "src/components/vorsorge/legacy-entries.tsx",
  "src/components/vorsorge/contact-choice.tsx",
  "src/lib/vorsorge/unreviewed.ts",
  "src/lib/vorsorge/burial-decision.ts",
];

/**
 * RC-N5: modules with texts that a channel imports directly and that are NOT checked text by text, each with its
 * reason. A new import of a text module that stands neither here nor in KANAELE fails the test. "geprüft 03.12.2026":
 * looked through once for subject-matter claims (the found ones are in the register); later changes are not caught.
 */
export const NICHT_KANAL = {
  "src/lib/inheritance/calculate.ts": "server-only, Rechner; Freigabe nur als Ganzes mit dem Regelwerk",
  "src/lib/inheritance/fraction.ts": "server-only, Bruchrechnung des Rechners",
  "src/lib/inheritance/rulesets.ts": "server-only, Regelwerk; Freigabe nur als Ganzes",
  "src/components/ui/button.tsx": "Bedienelement ohne eigene Texte (nur Klassen)",
  "src/components/ui/input.tsx": "Bedienelement ohne eigene Texte (nur Klassen)",
  "src/components/ui/progress.tsx": "Bedienelement ohne eigene Texte (nur Klassen)",
  "src/lib/store/use-amanah-store.ts": "geprüft 03.12.2026: Speichermeldungen",
  "src/components/modules/module-page.tsx": "geprüft 03.12.2026: Bedienhinweis",
  "src/components/islamic-knowledge/related-knowledge.tsx": "geprüft 03.12.2026: Verweise ins Wissenszentrum (Strang C, Freigabe je Text)",
  "src/lib/documents/model.ts": "geprüft 03.12.2026: Titel, Bedienhinweise, Abgrenzungen und Verweise auf Ansprechpersonen",
  "src/components/documents/document-view.tsx": "geprüft 03.12.2026: Druckhinweise",
  "src/components/vorsorge/choice-group.tsx": "geprüft 03.12.2026: Bedienelement",
  "src/components/vorsorge/guarded-text.tsx": "geprüft 03.12.2026: Geheimnisschutz-Meldungen",
  "src/lib/vorsorge/digital-legacy.ts": "geprüft 03.12.2026: Beschriftungen und Auswahlwerte",
  "src/lib/vorsorge/digital-letters.ts": "geprüft 03.12.2026: Beschriftungen; die Vorlagen selbst stehen im Register",
  "src/lib/validation/secret-like.ts": "geprüft 03.12.2026: Geheimnisschutz-Meldungen",
  "src/lib/validation/secret-guard.ts": "geprüft 03.12.2026: Geheimnisschutz-Meldungen",
  "src/lib/vorsorge/ghusl-kafan-wishes.ts": "geprüft 03.12.2026: Fragen und Auswahlwerte; die Regeltexte stehen im Register",
  "src/lib/modules/janazah-sections.ts": "geprüft 03.12.2026: Beschriftungen",
  "src/lib/server/auth-utils.ts": "geprüft 03.12.2026: Servermeldung",
  "src/lib/utils/date-input.ts": "geprüft 03.12.2026: Datumsmeldungen",
  "src/lib/vorsorge/power-of-attorney.ts": "geprüft 03.12.2026: Beschriftungen und Hinweis auf die ausstehende rechtliche Prüfung",
};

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

/**
 * Attributes and properties whose string values are technical, not text for people. RC-N5: only values without white
 * space count as technical there (a sentence under "value" or "name" is checked), except for the list-valued ones.
 */
const LISTENWERTE = new Set(["className", "d", "viewBox", "sizes", "rel", "aria-labelledby", "aria-describedby", "aria-controls", "data-testid", "testId"]);
const nurTechnisch = (name, wert) => LISTENWERTE.has(name) || !/\s/.test(wert.trim());
const TECHNISCHE_ATTRIBUTE = new Set(["className", "data-testid", "testId", "id", "key", "href", "type", "role", "htmlFor", "name", "variant", "size", "inputMode", "autoComplete", "rel", "target", "method", "src", "as", "lang", "dir", "mode", "pattern", "step", "min", "max", "form", "aria-hidden", "aria-live", "aria-current", "aria-describedby", "aria-labelledby", "aria-controls", "aria-invalid", "aria-expanded", "data-state", "loading", "sizes", "fill", "stroke", "viewBox", "d"]);
const TECHNISCHE_SCHLUESSEL = new Set(["value", "id", "field", "part", "type", "kind", "key", "href", "testId", "icon", "variant", "size", "status", "art", "kanal", "path", "route", "url", "section", "area", "subtopicId", "className", "modulePath", "moduleId", "fieldId", "helpId", "headers", "method", "cache"]);
/** Properties and attributes that carry text for people even as a single lower-case word. */
const SICHTBAR = new Set(["label", "question", "helpText", "title", "text", "description", "intro", "summary", "hint", "message", "notice", "error", "warning", "placeholder", "aria-label", "alt", "cta", "fehler", "meldung", "hinweis", "note"]);

const nameVon = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isPrivateIdentifier(n)) ? n.text : n && ts.isJsxNamespacedName?.(n) ? `${n.namespace.text}:${n.name.text}` : undefined);

/** Technical by its place in the tree (imports, types, class names, comparisons, keys, technical properties). */
function technisch(node, wert) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p) || ts.isLiteralTypeNode(p) || ts.isImportTypeNode?.(p)) return true;
  if (ts.isCallExpression(p) && (p.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(p.expression) && ["require", "cn", "clsx"].includes(p.expression.text)))) return true;
  const attribut = (name) => TECHNISCHE_ATTRIBUTE.has(name) && nurTechnisch(name, wert);
  if (ts.isJsxAttribute(p)) return attribut(nameVon(p.name) ?? "");
  if (ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent)) return attribut(nameVon(p.parent.name) ?? "");
  if (ts.isPropertyAssignment(p) && p.name === node) return true; // object key
  if (ts.isPropertyAssignment(p) && p.initializer === node) {
    const name = nameVon(p.name) ?? "";
    return TECHNISCHE_SCHLUESSEL.has(name) && !SICHTBAR.has(name) && nurTechnisch(name, wert);
  }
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

/** Names a top-level statement declares. */
const deklariert = (st) => (ts.isVariableStatement(st) ? st.declarationList.declarations.map((d) => nameVon(d.name)) : [st.name?.text]).filter(Boolean);

/** The declaration `nur` and every top-level declaration of the same file it refers to, directly or indirectly (RC-N5). */
function mitVerweisen(quelle, nur) {
  const nachName = new Map(quelle.statements.filter((st) => !ts.isImportDeclaration(st)).flatMap((st) => deklariert(st).map((n) => [n, st])));
  const gewaehlt = new Set();
  const offen = [nur];
  while (offen.length) {
    const st = nachName.get(offen.pop());
    if (!st || gewaehlt.has(st)) continue;
    gewaehlt.add(st);
    const lauf = (n) => {
      if (ts.isIdentifier(n) && nachName.has(n.text)) offen.push(n.text);
      ts.forEachChild(n, lauf);
    };
    lauf(st);
  }
  return quelle.statements.filter((st) => gewaehlt.has(st));
}

/**
 * User-facing texts of a source file (or of one top-level declaration and what it refers to). Anything with a letter of
 * any script, a section sign or a fraction counts,
 * except where the tree says it is technical; a single lower-case token counts only in a visible place.
 * @param {string} code
 * @param {{ datei?: string, nur?: string | null }} [optionen]
 */
export function extrahiereTexte(code, { datei = "x.tsx", nur = null } = {}) {
  const quelle = ts.createSourceFile(datei, code, ts.ScriptTarget.Latest, true, datei.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = new Set();
  const nimm = (roh, node, jsx = false) => {
    const t = roh.replace(/\s+/g, " ").trim();
    if (!t || !/[\p{L}§]|(?<![\w/.-])\d{1,2}\/\d{1,2}(?![\w/.-])/u.test(t)) return;
    if (!jsx && technisch(node, t)) return;
    // RC-N5: in a visible place the class-list rule never drops a text of several words.
    if (!jsx && (BEZEICHNER(t) || (KLASSEN(t) && !(sichtbarerOrt(node) && /\s/.test(t))))) return;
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
  if (nur) mitVerweisen(quelle, nur).forEach(besuche);
  else besuche(quelle);
  return [...out].sort();
}

function importZiel(von, spec) {
  const basis = spec.startsWith("@/") ? path.join("src", spec.slice(2)) : spec.startsWith(".") ? path.join(path.dirname(von), spec) : null;
  if (!basis) return null;
  return [basis, `${basis}.ts`, `${basis}.tsx`, path.join(basis, "index.ts"), path.join(basis, "index.tsx")].find((k) => /\.tsx?$/.test(k) && existsSync(path.join(ROOT, k)) && statSync(path.join(ROOT, k)).isFile()) ?? null;
}

/** Runtime imports of a source file (type-only imports leave no code behind). */
function laufzeitImporte(code, datei) {
  const quelle = ts.createSourceFile(datei, code, ts.ScriptTarget.Latest, true, datei.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  return quelle.statements.flatMap((st) => {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier) return [];
    const c = st.importClause;
    const namen = c?.namedBindings;
    if (st.isTypeOnly || c?.isTypeOnly || (c && !c.name && namen && ts.isNamedImports(namen) && namen.elements.every((e) => e.isTypeOnly))) return [];
    return [st.moduleSpecifier.text];
  });
}

/** RC-N5: modules with texts that a channel imports directly and that are not channels themselves: file -> importers. */
export function importeOhneKanal() {
  const kanaele = new Set(kanalDateien().map(([f]) => f));
  const out = {};
  for (const f of kanaele) {
    for (const spec of laufzeitImporte(readFileSync(path.join(ROOT, f), "utf8"), f)) {
      const ziel = importZiel(f, spec);
      if (!ziel || kanaele.has(ziel) || !extrahiereTexte(readFileSync(path.join(ROOT, ziel), "utf8"), { datei: ziel }).length) continue;
      (out[ziel] ??= []).push(f);
    }
  }
  return out;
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

/** The fixture: neutral texts ("texte") and texts a person still has to decide on ("zurEntscheidung"). */
const fixture = () => (existsSync(LISTE) ? JSON.parse(readFileSync(LISTE, "utf8")) : {});

export function unklassifiziert() {
  const { texte = {}, zurEntscheidung = {} } = fixture();
  const bekannt = Object.fromEntries([...new Set([...Object.keys(texte), ...Object.keys(zurEntscheidung)])].map((k) => [k, [...(texte[k] ?? []), ...(zurEntscheidung[k] ?? [])]]));
  return pruefe(aktuelleTexte(), bekannt);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--schreiben")) {
    const { texte: alt = {}, zurEntscheidung = {} } = fixture();
    const neu = Object.fromEntries(Object.entries(aktuelleTexte()).map(([k, v]) => [k, v.filter((t) => !(zurEntscheidung[k] ?? []).includes(t))]));
    const flach = (x) => new Set(Object.entries(x).flatMap(([k, v]) => v.map((t) => `${k}: ${t}`)));
    const [a, n] = [flach(alt), flach(neu)];
    for (const t of n) if (!a.has(t)) console.log(`+ ${t}`);
    for (const t of a) if (!n.has(t)) console.log(`- ${t}`);
    const daten = {
      _hinweis:
        "AB-4 (Owner 02.12.2026), Extraktor gehärtet nach Fable RC-M2: als neutral eingestufte Texte der Testament- und Erbrechtskanäle (Fragen, Bedienhinweise, Beschriftungen, Meldungen; keine fachliche Aussage). Eingestuft von Strang D (Agent); Stand d8e8bc8 von Fable bestätigt (278 Texte), Erweiterung RC1-Fix zur Bestätigung. Jede Änderung braucht eine Durchsicht des Diffs (node scripts/testing/erbrecht-texte.mjs --schreiben zeigt ihn); bei Zweifel ins Register (src/lib/release/erbrecht-inhalte.json), nicht hierher.",
      zurEntscheidung,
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
