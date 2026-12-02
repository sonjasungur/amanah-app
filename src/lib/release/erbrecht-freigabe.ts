import "server-only";
import daten from "./erbrecht-inhalte.json";
import { FACHGEBIETE, type Fachgebiet } from "./release-list";
import type { InheritanceHintCode, InheritanceTrafficLight } from "@/lib/domain/validation";
import type { AmpelTexte, VorbereitungHinweise } from "./erbrecht-typen";

/**
 * Subject-area release lock for unreviewed inheritance content (Owner 02.12.2026, Strang D).
 *
 * Every legal or religious inheritance statement outside the knowledge centre is held in erbrecht-inhalte.json
 * and leaves the server only through this module: the text goes out when every subject area it touches is
 * released in the release list of Strang C (src/lib/release/islamische-inhalte.json, fachgebiete; religion =
 * Islamic source check, recht = law firm release, kept separate). Otherwise the neutral replacement text or nothing.
 * Fail-closed: a missing or malformed release, an unknown subject area or an unknown text id never releases.
 */

export interface ErbrechtInhalt {
  id: string;
  kanal: string;
  fachgebiete: Fachgebiet[];
  text: string;
}

const ALLE: readonly Fachgebiet[] = ["religion", "medizin", "recht"];
export const ERBRECHT_ERSATZTEXT: string = daten.ersatztext;
export const ERBRECHT_INHALTE: readonly ErbrechtInhalt[] = daten.inhalte as unknown as ErbrechtInhalt[];
const NACH_ID = new Map(ERBRECHT_INHALTE.map((x) => [x.id, x]));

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

export function erbrechtInhaltFreigegeben(id: string, areas: unknown = FACHGEBIETE): boolean {
  const inhalt = NACH_ID.get(id);
  return Boolean(inhalt && fachgebieteFreigegeben(inhalt.fachgebiete, areas));
}

/** The released text, or null (unknown id or subject area not released). */
export function erbrechtTextOderNull(id: string, areas: unknown = FACHGEBIETE): string | null {
  return erbrechtInhaltFreigegeben(id, areas) ? NACH_ID.get(id)!.text : null;
}

/** The released text, or the neutral replacement text. */
export function erbrechtText(id: string, areas: unknown = FACHGEBIETE): string {
  return erbrechtTextOderNull(id, areas) ?? ERBRECHT_ERSATZTEXT;
}

const LABELS: InheritanceTrafficLight[] = ["green", "yellow", "red"];
const CODES: InheritanceHintCode[] = ["alles", "toechter", "sadaqa-drittel", "stiefkinder", "nicht-muslimisch", "ausland-firma", "grunddaten"];

/**
 * Texts of the keyword traffic light on /dashboard/testament. It needs the product flag (lawyer approval, Doku 36 A9)
 * and the release of every subject area of all its texts; otherwise null and the page shows the neutral questions.
 */
export function ampelTexte({ flag, areas = FACHGEBIETE }: { flag: boolean; areas?: unknown }): AmpelTexte | null {
  if (!flag) return null;
  const ids = ["ampel.hinweis", ...LABELS.map((l) => `ampel.label.${l}`), ...CODES.map((c) => `ampel.text.${c}`)];
  if (!ids.every((id) => erbrechtInhaltFreigegeben(id, areas))) return null;
  const t = (id: string) => NACH_ID.get(id)!.text;
  return {
    hinweis: t("ampel.hinweis"),
    labels: Object.fromEntries(LABELS.map((l) => [l, t(`ampel.label.${l}`)])) as AmpelTexte["labels"],
    texte: Object.fromEntries(CODES.map((c) => [c, t(`ampel.text.${c}`)])) as AmpelTexte["texte"],
  };
}

/** Texts of the testament preparation: step help, note on percentages, scholar question, norm references. */
export function vorbereitungHinweise({ regelwerkFreigegeben, areas = FACHGEBIETE }: { regelwerkFreigegeben: boolean; areas?: unknown }): VorbereitungHinweise {
  const schrittHilfe: Record<string, string> = {};
  const normen: Record<string, string> = {};
  let normGesperrt = false;
  for (const x of ERBRECHT_INHALTE) {
    if (x.id.startsWith("schritt.")) schrittHilfe[x.id.slice(8)] = erbrechtText(x.id, areas);
    if (x.id.startsWith("norm.")) {
      const text = erbrechtTextOderNull(x.id, areas);
      if (text) normen[x.id.slice(5)] = text;
      else normGesperrt = true;
    }
  }
  return {
    schrittHilfe,
    normen: normGesperrt ? {} : normen,
    normenErsatz: normGesperrt ? ERBRECHT_ERSATZTEXT : null,
    prozentHinweis: erbrechtText("vorbereitung.prozent-hinweis", areas),
    gelehrtenfrage: regelwerkFreigegeben ? erbrechtTextOderNull("vorbereitung.gelehrtenfrage", areas) : null,
  };
}
