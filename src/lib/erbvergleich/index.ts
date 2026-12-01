import "server-only";
import type { ErbvergleichInput } from "./types";
import { nutzeransicht, type NutzerZeile } from "./intern/schalter";
import { vergleiche } from "./intern/vergleich";

/**
 * The ONLY public entry of the Erbvergleich (Owner-Vorgabe 01.12.2026, Fable NP-3).
 *
 * Server-side only. It checks the complete lock itself (switch AMANAH_ERBVERGLEICH, Kanzlei and Fachperson reviews for
 * the current version, reviewed farāʾiḍ rule set, case "berechnet" on both sides). While locked it returns only
 * { gesperrt: true, grund } – no shares, no Pflichtteil figures, no review scenarios. Unlocked it returns shares only.
 *
 * The Erbvergleich is a self-contained locked module: no other function of the app depends on it, so its release can
 * never block the rest of the go-live (guard test: src/__tests__/erbvergleich-waechter.test.ts).
 */
export type ErbvergleichFuerNutzer =
  | { gesperrt: true; grund: "gesperrt" | "fehlende_angaben" | "eingabefehler" }
  | { gesperrt: false; zeilen: NutzerZeile[]; fragen: string[] };

export function erbvergleichFuerNutzer(input: ErbvergleichInput): ErbvergleichFuerNutzer {
  const ergebnis = vergleiche(input);
  if (ergebnis.status === "fehlend") return { gesperrt: true, grund: "fehlende_angaben" };
  if (ergebnis.status === "eingabefehler") return { gesperrt: true, grund: "eingabefehler" };
  const ansicht = nutzeransicht(ergebnis);
  return ansicht ? { gesperrt: false, ...ansicht } : { gesperrt: true, grund: "gesperrt" };
}

export type { ErbvergleichInput } from "./types";
export type { NutzerZeile } from "./intern/schalter";
