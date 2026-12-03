import "server-only";
import daten from "./erbrecht-inhalte.json";
import { mindestErfuellt } from "./mindest-fachgebiete";
import { FACHGEBIETE, contentHash, stabil, type Fachgebiet } from "./release-list";
import type { AmpelTexte, InheritanceHintCode, InheritanceTrafficLight, VorbereitungHinweise } from "./erbrecht-typen";

/**
 * Subject-area release lock for unreviewed inheritance content (Owner 02.12.2026, Strang D).
 *
 * Every legal or religious inheritance statement outside the knowledge centre is held in erbrecht-inhalte.json
 * and leaves the server only through this module: the text goes out when every subject area it touches is
 * released in the release list of Strang C (src/lib/release/islamische-inhalte.json, fachgebiete; religion =
 * Islamic source check, recht = law firm release, kept separate). Otherwise the neutral replacement text or nothing.
 * Fail-closed: a missing or malformed release, an unknown subject area or an unknown text id never releases.
 * Hardening 02.12.2026 (risk 5): the subject area alone is not enough. Each text also needs its own release record,
 * the same pattern as isReleased in fast/c: active, checked, with both report and date, and bound to the content hash
 * contentHash({ id, text, fachgebiete }). A changed text or subject-area mark voids its release. Shipped: none active.
 * Fable RC-N9: the subject-area mark has a lower bound outside this register (mindest-fachgebiete.ts); a new record
 * cannot drop an area, and an id without a fixed minimum is never released.
 */

/** Per-text release, set by the owner only after the check (subject area recht: law firm; religion: source check). */
export interface ErbrechtFreigabe {
  aktiv: boolean;
  pruefung: "ausstehend" | "freigegeben";
  hash: string | null;
  bericht: string | null;
  datum: string | null;
}

export interface ErbrechtInhalt {
  id: string;
  kanal: string;
  fachgebiete: Fachgebiet[];
  text: string;
  /**
   * RC-N1: scope of a B checklist entry or letter template (every field of the source that decides to whom, where and
   * how the text is shown; computed in b-inhalte.ts). Part of the hash; without it such a text is never released.
   */
  geltung?: Record<string, unknown>;
  freigabe: ErbrechtFreigabe;
}

/** Release records per text id; the default is the register itself. Tests may pass simulated records. */
export type ErbrechtEintraege = Readonly<Record<string, unknown>>;

const ALLE: readonly Fachgebiet[] = ["religion", "medizin", "recht"];
export const ERBRECHT_ERSATZTEXT: string = daten.ersatztext;
export const ERBRECHT_INHALTE: readonly ErbrechtInhalt[] = daten.inhalte as unknown as ErbrechtInhalt[];
const NACH_ID = new Map(ERBRECHT_INHALTE.map((x) => [x.id, x]));
const REGISTER_EINTRAEGE: ErbrechtEintraege = Object.fromEntries(ERBRECHT_INHALTE.map((x) => [x.id, x.freigabe]));

/**
 * The hash a release record must carry: over what is delivered (id, text), its subject areas (AB-6) and its scope
 * (RC-N1), so a changed text, subject-area mark or scope voids the release. scripts/validate-erbrecht-release.mjs
 * computes the same.
 */
export function erbrechtInhaltHash(x: Pick<ErbrechtInhalt, "id" | "text" | "fachgebiete" | "geltung">): string {
  return contentHash({ id: x.id, text: x.text, fachgebiete: [...x.fachgebiete], ...(x.geltung ? { geltung: stabil(x.geltung) } : {}) });
}

/** B checklists, letter templates and statements taken out of the client (hinweis.*) need a scope (RC-N1). */
const brauchtGeltung = (x: Pick<ErbrechtInhalt, "id" | "kanal">) => /^(checkliste|vorlage|hinweis)\./.test(x.id) || x.kanal === "bestattung-checklisten" || x.kanal === "digitaler-nachlass-vorlagen";
const hatGeltung = (g: unknown) => Boolean(g && typeof g === "object" && !Array.isArray(g) && Object.keys(g).length > 0);

function eintragGueltig(x: ErbrechtInhalt, eintraege: ErbrechtEintraege): boolean {
  if (brauchtGeltung(x) && !hatGeltung(x.geltung)) return false;
  if (!mindestErfuellt("erbrecht", x.id, x.text, x.fachgebiete)) return false;
  const f = eintraege[x.id];
  if (!f || typeof f !== "object") return false;
  const r = f as Record<string, unknown>;
  const gesetzt = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  return r.aktiv === true && r.pruefung === "freigegeben" && r.hash === erbrechtInhaltHash(x) && gesetzt(r.bericht) && gesetzt(r.datum);
}

/**
 * True only if `areas` is an object in which every named subject area is exactly `true`.
 * An empty or missing list needs all three areas (as isReleased in release-list.ts); an unknown area never passes.
 */
export function fachgebieteFreigegeben(gebiete: readonly unknown[] | null | undefined, areas: unknown = FACHGEBIETE): boolean {
  if (!areas || typeof areas !== "object" || Array.isArray(areas)) return false;
  const liste = Array.isArray(gebiete) && gebiete.length > 0 ? gebiete : ALLE;
  if (liste.some((g) => !ALLE.includes(g as Fachgebiet))) return false;
  return liste.every((g) => (areas as Record<string, unknown>)[g as string] === true);
}

/** Subject areas released AND the text's own record active with the matching content hash. */
export function erbrechtInhaltFreigegeben(id: string, areas: unknown = FACHGEBIETE, eintraege: ErbrechtEintraege = REGISTER_EINTRAEGE): boolean {
  const inhalt = NACH_ID.get(id);
  return Boolean(inhalt && inhaltFreigegeben(inhalt, areas, eintraege));
}

/** The same decision for a given register entry (default records: the entry's own). */
export function inhaltFreigegeben(inhalt: ErbrechtInhalt, areas: unknown = FACHGEBIETE, eintraege: ErbrechtEintraege = { [inhalt.id]: inhalt.freigabe }): boolean {
  return fachgebieteFreigegeben(inhalt.fachgebiete, areas) && eintragGueltig(inhalt, eintraege);
}

/** The released text, or null (unknown id, subject area or text not released). */
export function erbrechtTextOderNull(id: string, areas: unknown = FACHGEBIETE, eintraege: ErbrechtEintraege = REGISTER_EINTRAEGE): string | null {
  return erbrechtInhaltFreigegeben(id, areas, eintraege) ? NACH_ID.get(id)!.text : null;
}

/** The released text, or the neutral replacement text. */
export function erbrechtText(id: string, areas: unknown = FACHGEBIETE, eintraege: ErbrechtEintraege = REGISTER_EINTRAEGE): string {
  return erbrechtTextOderNull(id, areas, eintraege) ?? ERBRECHT_ERSATZTEXT;
}

const LABELS: InheritanceTrafficLight[] = ["green", "yellow", "red"];
const CODES: InheritanceHintCode[] = ["alles", "toechter", "sadaqa-drittel", "stiefkinder", "nicht-muslimisch", "ausland-firma", "grunddaten"];

/**
 * Texts of the keyword traffic light on /dashboard/testament. It needs the product flag (lawyer approval, Doku 36 A9)
 * and the release of every subject area of all its texts; otherwise null and the page shows the neutral questions.
 */
export function ampelTexte({ flag, areas = FACHGEBIETE, eintraege = REGISTER_EINTRAEGE }: { flag: boolean; areas?: unknown; eintraege?: ErbrechtEintraege }): AmpelTexte | null {
  if (!flag) return null;
  const ids = ["ampel.hinweis", ...LABELS.map((l) => `ampel.label.${l}`), ...CODES.map((c) => `ampel.text.${c}`)];
  if (!ids.every((id) => erbrechtInhaltFreigegeben(id, areas, eintraege))) return null;
  const t = (id: string) => NACH_ID.get(id)!.text;
  return {
    hinweis: t("ampel.hinweis"),
    labels: Object.fromEntries(LABELS.map((l) => [l, t(`ampel.label.${l}`)])) as AmpelTexte["labels"],
    texte: Object.fromEntries(CODES.map((c) => [c, t(`ampel.text.${c}`)])) as AmpelTexte["texte"],
  };
}

/**
 * Texts of the testament preparation: step help, note on percentages, scholar question, norm references.
 * Each norm reference is released on its own (subject area recht + its own record); missing ones are left out and one
 * neutral line says so.
 */
export function vorbereitungHinweise({ regelwerkFreigegeben, areas = FACHGEBIETE, eintraege = REGISTER_EINTRAEGE }: { regelwerkFreigegeben: boolean; areas?: unknown; eintraege?: ErbrechtEintraege }): VorbereitungHinweise {
  const schrittAussage: Record<string, string> = {};
  const normen: Record<string, string> = {};
  let normGesperrt = false;
  // A step may have several parts (schritt.<id>.<teil>, e.g. a legal and a religious one, released separately):
  // released parts are shown, a locked part adds the replacement text once.
  const teile = new Map<string, { frei: string[]; gesperrt: boolean }>();
  for (const x of ERBRECHT_INHALTE) {
    if (x.id.startsWith("schritt.")) {
      const schritt = x.id.slice(8).split(".")[0];
      const t = teile.get(schritt) ?? { frei: [], gesperrt: false };
      const text = erbrechtTextOderNull(x.id, areas, eintraege);
      if (text) t.frei.push(text);
      else t.gesperrt = true;
      teile.set(schritt, t);
    }
    if (x.id.startsWith("norm.")) {
      const text = erbrechtTextOderNull(x.id, areas, eintraege);
      if (text) normen[x.id.slice(5)] = text;
      else normGesperrt = true;
    }
  }
  for (const [schritt, t] of teile) schrittAussage[schritt] = [...t.frei, ...(t.gesperrt ? [ERBRECHT_ERSATZTEXT] : [])].join(" ");
  return {
    schrittAussage,
    normen,
    normenErsatz: normGesperrt ? ERBRECHT_ERSATZTEXT : null,
    prozentHinweis: erbrechtText("vorbereitung.prozent-hinweis", areas, eintraege),
    gelehrtenfrage: regelwerkFreigegeben ? erbrechtTextOderNull("vorbereitung.gelehrtenfrage", areas, eintraege) : null,
  };
}
