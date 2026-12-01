import "server-only";
import type { ErbvergleichErgebnis, ErbvergleichInput } from "../types";
import { vergleiche } from "./vergleich";

/**
 * INTERNAL entry of the Erbvergleich (calculation core and review scenarios). Only for automated tests and the
 * review export for Kanzlei and Fachperson – never for the app. The guard test src/__tests__/erbvergleich-waechter.test.ts
 * ensures that nothing outside src/lib/erbvergleich/** and src/__tests__/** imports this folder.
 *
 * The result contains review scenarios (Ausschlagung with/without Anwachsung, internal review values) that are legally
 * unresolved and must never reach a user.
 */
export interface PruefKontext {
  zweck: "pruefung";
}

export function erbvergleichIntern(input: ErbvergleichInput, kontext: PruefKontext): ErbvergleichErgebnis {
  if (kontext?.zweck !== "pruefung") throw new Error("erbvergleichIntern: nur im Prüfkontext ({ zweck: \"pruefung\" }) aufrufbar.");
  if (process.env.NODE_ENV === "production" && !process.env.VITEST) {
    throw new Error("erbvergleichIntern: in der Produktion nicht verfügbar – nur Tests und Prüfexport.");
  }
  return vergleiche(input);
}

export { ERBVERGLEICH_VERSION } from "./vergleich";
export { AUSSCHLUSSKRITERIEN, akVerhindertQuoten } from "./ausschluss";
export { pruefeEingabe } from "./pruefung";
export { darfAngezeigtWerden, isErbvergleichDisplayable, isErbvergleichEnabled, ERBVERGLEICH_PRUEFUNG, type ErbvergleichPruefung, type Pruefvermerk } from "./schalter";
