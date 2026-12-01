import "server-only";
import type { ErbvergleichInput } from "./types";
import { pruefeEingabe } from "./intern/pruefung";
import { globaleSperreOffen, nutzeransicht, type NutzerZeile } from "./intern/schalter";
import { vergleiche } from "./intern/vergleich";

/**
 * The ONLY public entry of the Erbvergleich (Owner-Vorgabe 01.12.2026).
 *
 * Server-side only. Order of checks: malformed input → "eingabefehler"; unanswered facts → "fehlende_angaben"; global
 * lock closed (switch AMANAH_ERBVERGLEICH, Kanzlei and Fachperson reviews for this version, reviewed farāʾiḍ rule set –
 * all read from fixed central values) → "gesperrt" without computing anything; case not "berechnet" on both sides →
 * "gesperrt". Unlocked it returns shares only – never Pflichtteil figures or review scenarios.
 *
 * The Erbvergleich is a self-contained locked module: no other function of the app depends on it, so its release can
 * never block the rest of the go-live (guard test: src/__tests__/erbvergleich-waechter.test.ts).
 */
export type ErbvergleichFuerNutzer =
  | { gesperrt: true; grund: "gesperrt" | "fehlende_angaben" | "eingabefehler" }
  | { gesperrt: false; zeilen: NutzerZeile[]; fragen: string[] };

export function erbvergleichFuerNutzer(input: ErbvergleichInput): ErbvergleichFuerNutzer {
  const { fehler, fehlend } = pruefeEingabe(input);
  if (fehler.length) return { gesperrt: true, grund: "eingabefehler" };
  if (fehlend.length) return { gesperrt: true, grund: "fehlende_angaben" };
  if (!globaleSperreOffen()) return { gesperrt: true, grund: "gesperrt" };
  const ansicht = nutzeransicht(vergleiche(input));
  return ansicht ? { gesperrt: false, ...ansicht } : { gesperrt: true, grund: "gesperrt" };
}

export type { ErbvergleichInput } from "./types";
export type { NutzerZeile } from "./intern/schalter";
