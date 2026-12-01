import { AUSSCHLUSSKRITERIEN } from "./ausschluss";
import { SONDERUMSTAENDE, type Abkoemmling, type AkId, type ErbvergleichInput } from "./types";

/**
 * Input check before any calculation (Fable H1, H2, N5).
 * - fehler: the input is malformed (duplicate IDs, unknown exclusion criterion, wrong types) → status "eingabefehler".
 * - fehlend: a decision-relevant fact is unanswered or contradictory → status "fehlend", never treated as "no".
 * Same semantics as `missing` in src/lib/testament/faraid-mapping.ts.
 */
export function pruefeEingabe(input: ErbvergleichInput): { fehler: string[]; fehlend: string[] } {
  const fehler: string[] = [];
  const fehlend: string[] = [];
  const i = input as Partial<ErbvergleichInput> & Record<string, unknown>;

  const istBool = (v: unknown) => v === true || v === false;
  const sex = (v: unknown) => v === "m" || v === "f";

  if (!i.erblasser || !sex(i.erblasser.sex)) fehlend.push("Geschlecht der verstorbenen Person");
  if (!Array.isArray(i.ehegatten)) fehlend.push("Ehegatte (keiner oder Angaben)");
  if (!Array.isArray(i.kinder)) fehlend.push("Kinder (keine oder Angaben)");
  if (!i.vater || !istBool(i.vater.alive)) fehlend.push("Lebt der Vater?");
  if (!i.mutter || !istBool(i.mutter.alive)) fehlend.push("Lebt die Mutter?");
  if (!Array.isArray(i.geschwister)) fehlend.push("Geschwister (keine oder Angaben)");
  if (!istBool(i.grosselternLeben)) fehlend.push("Leben Großeltern?");

  if (Array.isArray(i.ehegatten)) {
    if (i.ehegatten.length > 0 && !i.gueterstand) fehlend.push("Güterstand");
    i.ehegatten.forEach((e, n) => {
      if (!sex(e?.sex)) fehlend.push(`Geschlecht des Ehegatten ${e?.id ?? n + 1}`);
    });
  }

  // Exclusion criteria: a complete yes/no list, unknown IDs are input errors.
  const ak = i.ausschlusskriterien;
  if (!ak || typeof ak !== "object" || Array.isArray(ak)) {
    fehlend.push("Ausschlusskriterien AK-01 bis AK-28");
  } else {
    for (const key of Object.keys(ak)) if (!(key in AUSSCHLUSSKRITERIEN)) fehler.push(`Unbekanntes Ausschlusskriterium: ${key}`);
    for (const id of Object.keys(AUSSCHLUSSKRITERIEN) as AkId[]) {
      if (!istBool((ak as Record<string, unknown>)[id])) fehlend.push(`${id}: ${AUSSCHLUSSKRITERIEN[id].kurz}`);
    }
  }
  const su = i.sonderumstaende;
  if (!su || typeof su !== "object") fehlend.push("Besondere Umstände");
  else {
    for (const key of Object.keys(su)) if (!(SONDERUMSTAENDE as readonly string[]).includes(key)) fehler.push(`Unbekannter Sonderumstand: ${key}`);
    for (const k of SONDERUMSTAENDE) if (!istBool((su as Record<string, unknown>)[k])) fehlend.push(`Besonderer Umstand: ${k}`);
  }

  // Descendants: predeceased persons need an explicit list of their own descendants (representation).
  const ids: string[] = [];
  const baum = (ps: Abkoemmling[] | undefined, wo: string) => {
    for (const p of ps ?? []) {
      if (!p || typeof p.id !== "string" || !p.id) {
        fehler.push(`Person ohne ID (${wo})`);
        continue;
      }
      ids.push(p.id);
      if (!sex(p.sex)) fehlend.push(`Geschlecht von ${p.id}`);
      if (!istBool(p.alive)) fehlend.push(`Lebt ${p.id}?`);
      if (p.alive === false && !Array.isArray(p.children)) fehlend.push(`Abkömmlinge von ${p.id} (keine oder Angaben)`);
      baum(p.children, wo);
    }
  };
  if (Array.isArray(i.kinder)) baum(i.kinder, "Kinder");
  if (Array.isArray(i.geschwister)) {
    baum(i.geschwister, "Geschwister");
    for (const g of i.geschwister) if (!["voll", "vaeterlich", "muetterlich"].includes(g?.seite)) fehlend.push(`Art der Geschwisterschaft von ${g?.id}`);
  }
  for (const e of Array.isArray(i.ehegatten) ? i.ehegatten : []) if (e?.id) ids.push(e.id);
  if (i.vater?.id) ids.push(i.vater.id);
  if (i.mutter?.id) ids.push(i.mutter.id);

  // H1: the grandparent answer and the third-order structure must agree.
  const gp = i.grosseltern;
  if (gp) {
    const paare = [gp.vaeterlich, gp.muetterlich];
    for (const p of paare) {
      ids.push(p.grossvater.id, p.grossmutter.id);
      baum(p.gemeinsameAbkoemmlinge, "Großeltern");
      baum(p.nurGrossvater, "Großeltern");
      baum(p.nurGrossmutter, "Großeltern");
    }
    const lebt = paare.some((p) => p.grossvater.alive || p.grossmutter.alive);
    if (istBool(i.grosselternLeben) && lebt !== i.grosselternLeben) {
      fehlend.push("Widerspruch: Angabe „Leben Großeltern?“ passt nicht zu den eingetragenen Großeltern");
    }
  }

  const doppelt = [...new Set(ids.filter((id, n) => ids.indexOf(id) !== n))];
  if (doppelt.length) fehler.push(`Doppelte Personen-ID: ${doppelt.join(", ")}`);
  return { fehler, fehlend };
}
