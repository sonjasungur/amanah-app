/**
 * Fable RC-N9: the minimum subject areas of a register entry, as the check scripts compute them: fixed per id in
 * src/lib/release/mindest-fachgebiete.json, widened by the keywords of the registered text. Must give the same result
 * as src/lib/release/mindest-fachgebiete.ts (a test compares both). Read from the repository, never from a register
 * passed on the command line.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
const TABELLE = lies("src/lib/release/mindest-fachgebiete.json");
const STICHWOERTER = lies("src/lib/release/stichwoerter.json");
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const muster = (liste) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${liste.map((t) => (t.endsWith("*") ? `${esc(t.slice(0, -1))}\\p{L}*` : esc(t))).join("|")})(?![\\p{L}\\p{N}])`, "iu");
const ABLEITUNG = [["medizin", muster(STICHWOERTER.medizin)], ["recht", muster(STICHWOERTER.recht)]];

/** The areas an entry must carry; null for an id without a fixed minimum. */
export function mindestFachgebiete(art, id, text) {
  const fest = Object.hasOwn(TABELLE[art], id) ? TABELLE[art][id] : undefined;
  if (!fest?.length) return null;
  return [...new Set([...fest, ...ABLEITUNG.filter(([, m]) => m.test(String(text ?? ""))).map(([g]) => g)])];
}

/** Findings of one entry (empty: the minimum is met). */
export function mindestBefunde(art, id, text, fachgebiete) {
  const mindest = mindestFachgebiete(art, id, text);
  if (!mindest) return [`${id}: keine Mindest-Fachgebiete festgelegt (src/lib/release/mindest-fachgebiete.json); der Eintrag bleibt gesperrt`];
  return mindest.filter((g) => !(Array.isArray(fachgebiete) && fachgebiete.includes(g))).map((g) => `${id}: Mindest-Fachgebiet ${g} fehlt (festgelegt außerhalb des Registers)`);
}
