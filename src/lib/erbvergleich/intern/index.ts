import "server-only";
import type { ErbvergleichErgebnis, ErbvergleichInput } from "../types";
import { pruefkontextAktiv } from "./schalter";
import { vergleiche } from "./vergleich";

/**
 * INTERNAL entry of the Erbvergleich (calculation core and review scenarios). Only for automated tests and the
 * review export for Kanzlei and Fachperson – never for the app. It requires BOTH the explicit context
 * { zweck: "pruefung" } AND the review context token, which exists only in the test helper (NP2-3); NODE_ENV and
 * VITEST play no role. The guard test ensures that nothing outside src/lib/erbvergleich/** and src/__tests__/**
 * imports this folder.
 *
 * The result contains review scenarios (Ausschlagung with/without Anwachsung, internal review values) that are legally
 * unresolved and must never reach a user.
 */
export interface PruefKontext {
  zweck: "pruefung";
}

export function erbvergleichIntern(input: ErbvergleichInput, kontext: PruefKontext): ErbvergleichErgebnis {
  if (kontext?.zweck !== "pruefung") throw new Error("erbvergleichIntern: nur im Prüfkontext ({ zweck: \"pruefung\" }) aufrufbar.");
  if (!pruefkontextAktiv()) throw new Error("erbvergleichIntern: Prüfkontext nicht aktiv – nur in Tests und im Prüfexport verfügbar.");
  return vergleiche(input);
}

export { ERBVERGLEICH_VERSION } from "./version";
export { AUSSCHLUSSKRITERIEN, akVerhindertQuoten } from "./ausschluss";
export { pruefeEingabe } from "./pruefung";
export {
  darfAngezeigtWerden,
  freigabeFuer,
  globaleSperreOffen,
  isErbvergleichDisplayable,
  isErbvergleichEnabled,
  ERBVERGLEICH_PRUEFUNG,
  type ErbvergleichPruefung,
  type Pruefvermerk,
} from "./schalter";
