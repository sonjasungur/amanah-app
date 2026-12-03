import "server-only";
import { detectAreas } from "./content-areas";
import tabelle from "./mindest-fachgebiete.json";
import type { Fachgebiet } from "./release-list";

/**
 * Fable RC-N9: the lower bound of the subject areas of a register entry. It lives outside the editable registers
 * (mindest-fachgebiete.json, fixed per id) and is widened by the keywords of the registered text (stichwoerter.json).
 * A new release record cannot drop an area. scripts/release-mindest.mjs computes the same.
 */
export type RegisterArt = "erbrecht" | "regeltext";

const TABELLE = tabelle as unknown as Record<RegisterArt, Record<string, Fachgebiet[]>>;

/** The areas an entry must carry; null for an id without a fixed minimum (fail-closed: never released). */
export function mindestFachgebiete(art: RegisterArt, id: string, text: string): Fachgebiet[] | null {
  const fest = Object.hasOwn(TABELLE[art], id) ? TABELLE[art][id] : undefined;
  return fest?.length ? [...new Set([...fest, ...detectAreas(text)])] : null;
}

/** True only if the id is known and the marked areas contain the whole minimum. Additional areas are allowed. */
export function mindestErfuellt(art: RegisterArt, id: string, text: string, fachgebiete: readonly unknown[] | null | undefined): boolean {
  const mindest = mindestFachgebiete(art, id, text);
  return Boolean(mindest && Array.isArray(fachgebiete) && mindest.every((g) => fachgebiete.includes(g)));
}
