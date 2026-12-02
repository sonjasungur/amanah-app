#!/usr/bin/env node
/**
 * Owner 02.12.2026 (Strang D): searches the browser artifacts of a build for unreviewed inheritance content.
 * Checks every text of src/lib/release/erbrecht-inhalte.json (20 characters or more; shorter labels are ordinary
 * words) and the step texts of the farāʾiḍ calculator. Exit 1 on any hit.
 * Usage: node scripts/check-erbrecht-bundle.mjs [.next/static]
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? ".next/static";
const register = JSON.parse(readFileSync("src/lib/release/erbrecht-inhalte.json", "utf8"));
const RECHNER = [
  "Ehefrau(en) mit Kindern",
  "Ehefrau(en) ohne Kinder",
  "Ehemann ohne Kinder",
  "Mutter mit Kindern",
  "Vater mit Kindern",
  "ʿAwl",
  "R2-063",
  "sunni-nuclear-family",
  "calculateFaraid",
];
const suchen = [
  ...register.inhalte.filter((x) => x.text.length >= 20).map((x) => ({ id: x.id, text: x.text })),
  ...RECHNER.map((text) => ({ id: "rechner", text })),
];
// Bundlers may escape non-ASCII characters (\uXXXX) and quotes; search for both spellings.
const escaped = (t) => t.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function dateien(d) {
  return readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    return statSync(p).isDirectory() ? dateien(p) : /\.(js|html|txt|json|css|map|rsc|segments)$/.test(n) ? [p] : [];
  });
}

const alle = dateien(dir);
const treffer = [];
for (const f of alle) {
  const code = readFileSync(f, "utf8");
  for (const s of suchen) if (code.includes(s.text) || code.includes(escaped(s.text))) treffer.push(`${f}: ${s.id}: ${s.text.slice(0, 60)}`);
}
console.log(`${alle.length} Dateien in ${dir}, ${suchen.length} Suchtexte, ${treffer.length} Treffer`);
for (const t of treffer) console.log(t);
process.exit(treffer.length ? 1 : 0);
