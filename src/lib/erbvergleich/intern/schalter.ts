import "server-only";
import { SUNNI_NUCLEAR_FAMILY_V1 } from "@/lib/inheritance/rulesets";
import type { RuleSet } from "@/lib/inheritance/types";
import type { Erbvergleich, ErbvergleichErgebnis, VergleichsZeile } from "../types";
import { ERBVERGLEICH_VERSION } from "./version";

/**
 * R4 Erbvergleich stays locked. A result may reach a user only if ALL of these hold (Fable M4):
 * 1. the server-side switch AMANAH_ERBVERGLEICH=true (never default to on),
 * 2. a recorded review by a lawyer (German side) AND an Islamic scholar (farāʾiḍ side), each for exactly the current
 *    ERBVERGLEICH_VERSION,
 * 3. the farāʾiḍ rule set is scholar_reviewed with name and date,
 * 4. this very case is "berechnet" on both sides (no sonderfall, no fachpruefung_noetig, no gesperrt).
 * Even then, nutzeransicht() removes the Pflichtteil quotas and testament consequences: a figure like
 * "Zusatzpflichtteil 1/8" is a statement on the user's individual legal position (R6 §4 f and §11) and is never shown.
 */
export interface Pruefvermerk {
  readonly name: string;
  readonly datum: string;
  readonly version: string;
}

export interface ErbvergleichPruefung {
  readonly kanzlei?: Pruefvermerk;
  readonly fachperson?: Pruefvermerk;
}

/** Frozen: a review can only be recorded by a code change with its own commit. */
export const ERBVERGLEICH_PRUEFUNG: ErbvergleichPruefung = Object.freeze({});

export function isErbvergleichEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AMANAH_ERBVERGLEICH === "true";
}

const gueltig = (p?: Pruefvermerk) => Boolean(p?.name.trim() && p.datum.trim() && p.version === ERBVERGLEICH_VERSION);

/** Global part of the lock: switch, both reviews for the current version, reviewed rule set. */
export function isErbvergleichDisplayable(
  enabled: boolean,
  pruefung: ErbvergleichPruefung = ERBVERGLEICH_PRUEFUNG,
  ruleSet: RuleSet = SUNNI_NUCLEAR_FAMILY_V1
): boolean {
  const regelwerkGeprueft = ruleSet.reviewStatus === "scholar_reviewed" && Boolean(ruleSet.reviewedBy?.trim()) && Boolean(ruleSet.reviewedAt?.trim());
  return enabled && gueltig(pruefung.kanzlei) && gueltig(pruefung.fachperson) && regelwerkGeprueft;
}

/**
 * Review context token (NP2-3). It exists only in the test helper src/__tests__/helpers/erbvergleich-pruefkontext.ts;
 * the guard test forbids the key anywhere outside the module and the tests. Independent of NODE_ENV and VITEST.
 */
const PRUEFKONTEXT = Symbol.for("amanah.erbvergleich.pruefkontext");

export function pruefkontextAktiv(): boolean {
  return (globalThis as Record<symbol, unknown>)[PRUEFKONTEXT] === true;
}

/** Global lock with the fixed central values only (switch from the server environment, frozen reviews, rule set). */
export function globaleSperreOffen(): boolean {
  return isErbvergleichDisplayable(isErbvergleichEnabled(process.env), ERBVERGLEICH_PRUEFUNG, SUNNI_NUCLEAR_FAMILY_V1);
}

/**
 * NP2-1: every calculating function of the internal part calls this first. It throws unless the test review context is
 * active or the global lock is open – a direct import of intern/* therefore yields no numbers in production.
 */
export function pruefeRechenfreigabe(): void {
  if (!pruefkontextAktiv() && !globaleSperreOffen()) {
    throw new Error("Erbvergleich gesperrt: Berechnung nur im Prüfkontext der Tests oder nach Freigabe (R4 §1).");
  }
}

/** Pure check of a case against given lock values (used by darfAngezeigtWerden and in tests). */
export function freigabeFuer(ergebnis: ErbvergleichErgebnis, enabled: boolean, pruefung: ErbvergleichPruefung, ruleSet: RuleSet): ergebnis is Erbvergleich {
  if (!ergebnis || ergebnis.status !== "ergebnis") return false;
  if (ergebnis.version !== ERBVERGLEICH_VERSION) return false;
  if (ergebnis.islamisch.regelwerk !== `${ruleSet.id}@${ruleSet.version}`) return false;
  return isErbvergleichDisplayable(enabled, pruefung, ruleSet) && ergebnis.deutsch.status === "berechnet" && ergebnis.islamisch.status === "berechnet";
}

/** NP2-1: only the fixed central values – no switch, review or rule set can be passed in. */
export function darfAngezeigtWerden(ergebnis: ErbvergleichErgebnis): ergebnis is Erbvergleich {
  return freigabeFuer(ergebnis, isErbvergleichEnabled(process.env), ERBVERGLEICH_PRUEFUNG, SUNNI_NUCLEAR_FAMILY_V1);
}

/** Fields users may see at all: shares only, conflicts as a question without figures. */
export interface NutzerZeile {
  personId: string;
  rolle: string;
  islamisch: VergleichsZeile["islamisch"];
  gesetzlich: VergleichsZeile["gesetzlich"];
}

/** Pure field selection (no lock check) – only called after darfAngezeigtWerden(); exported for the shape test. */
export function nutzerfelder(v: Erbvergleich): { zeilen: NutzerZeile[]; fragen: string[] } {
  return {
    zeilen: v.zeilen.map(({ personId, rolle, islamisch, gesetzlich }) => ({ personId, rolle, islamisch, gesetzlich })),
    fragen: v.konflikte.length ? ["Bitte anwaltlich prüfen lassen: Verhältnis der gewünschten Verteilung zum Pflichtteil (§§ 2303, 2305 BGB) und zum Güterstand."] : [],
  };
}

/** The only path towards users: enforces the lock with the central values; returns null while locked. */
export function nutzeransicht(ergebnis: ErbvergleichErgebnis): { zeilen: NutzerZeile[]; fragen: string[] } | null {
  return darfAngezeigtWerden(ergebnis) ? nutzerfelder(ergebnis) : null;
}
