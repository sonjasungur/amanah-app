import "server-only";
import { SUNNI_NUCLEAR_FAMILY_V1 } from "@/lib/inheritance/rulesets";
import type { RuleSet } from "@/lib/inheritance/types";
import type { Erbvergleich, ErbvergleichErgebnis, VergleichsZeile } from "../types";
import { ERBVERGLEICH_VERSION } from "./vergleich";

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

/** Global lock plus the status of this case and the rule set version it was computed with. */
export function darfAngezeigtWerden(
  ergebnis: ErbvergleichErgebnis,
  enabled: boolean,
  pruefung: ErbvergleichPruefung = ERBVERGLEICH_PRUEFUNG,
  ruleSet: RuleSet = SUNNI_NUCLEAR_FAMILY_V1
): ergebnis is Erbvergleich {
  if (ergebnis.status !== "ergebnis") return false;
  if (ergebnis.version !== ERBVERGLEICH_VERSION) return false;
  if (ergebnis.islamisch.regelwerk !== `${ruleSet.id}@${ruleSet.version}`) return false;
  return isErbvergleichDisplayable(enabled, pruefung, ruleSet) && ergebnis.deutsch.status === "berechnet" && ergebnis.islamisch.status === "berechnet";
}

/** Fields users may see at all: shares only, conflicts as a question without figures. */
export interface NutzerZeile {
  personId: string;
  rolle: string;
  islamisch: VergleichsZeile["islamisch"];
  gesetzlich: VergleichsZeile["gesetzlich"];
}

/**
 * The only path from the comparison towards users (Fable NP-3). It enforces the lock itself: without
 * darfAngezeigtWerden() – switch, both reviews for this version, reviewed rule set, case "berechnet" on both sides –
 * it returns null. Even then it never contains Pflichtteil quotas, testament consequences or internal review values.
 */
export function nutzeransicht(
  ergebnis: ErbvergleichErgebnis,
  env: Record<string, string | undefined> = process.env,
  pruefung: ErbvergleichPruefung = ERBVERGLEICH_PRUEFUNG,
  ruleSet: RuleSet = SUNNI_NUCLEAR_FAMILY_V1
): { zeilen: NutzerZeile[]; fragen: string[] } | null {
  if (!darfAngezeigtWerden(ergebnis, isErbvergleichEnabled(env), pruefung, ruleSet)) return null;
  const v: Erbvergleich = ergebnis;
  return {
    zeilen: v.zeilen.map(({ personId, rolle, islamisch, gesetzlich }) => ({ personId, rolle, islamisch, gesetzlich })),
    fragen: v.konflikte.length ? ["Bitte anwaltlich prüfen lassen: Verhältnis der gewünschten Verteilung zum Pflichtteil (§§ 2303, 2305 BGB) und zum Güterstand."] : [],
  };
}
