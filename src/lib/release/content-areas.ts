import terms from "./stichwoerter.json";
import type { Fachgebiet } from "./release-list";

/**
 * Fable Strang C H3/R1: which subject areas a text touches, by keyword (src/lib/release/stichwoerter.json, shared with
 * scripts/validate-islamic-release.mjs). Used to derive and cross-check the subject-area marks of the release list (a
 * mark may be broader, never narrower) and the per-part tags of the help box. Word boundaries are Unicode-aware, so
 * "Ärzte" and "ärztliche" match at the start of a word, while "Sonde" stays out of "besondere".
 */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function termPattern(list: readonly string[]): RegExp {
  const alts = list.map((t) => (t.endsWith("*") ? `${esc(t.slice(0, -1))}\\p{L}*` : esc(t)));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

export const MEDICAL_TERMS = termPattern(terms.medizin);
export const LEGAL_TERMS = termPattern(terms.recht);

export function detectAreas(text: string): Fachgebiet[] {
  const out: Fachgebiet[] = [];
  if (MEDICAL_TERMS.test(text)) out.push("medizin");
  if (LEGAL_TERMS.test(text)) out.push("recht");
  return out;
}
