import type { AmanahOrdnerData } from "@/lib/domain/types";

/**
 * Owner decision 01.12.2026: the testament preparation asks for the number of sons and daughters
 * directly. Values of the inheritance profile are offered as a suggestion only (never copied
 * silently, Datenlandkarte §7 R-10); different numbers in the two places, or children listed in
 * "Familie & Kontakte", are reported as a contradiction and nothing is calculated.
 */

type Data = Pick<AmanahOrdnerData, "testamentPreparation" | "inheritanceProfile"> & Partial<Pick<AmanahOrdnerData, "familyMembers">>;

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 30 ? v : null);
/** Profile numbers are passed on unchanged, so absurd values reach the calculator and are blocked there. */
const profileCount = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

export interface ChildCounts {
  /** Counts used for the model: from the preparation, else from the profile (when it has any child). */
  sons: number | null;
  daughters: number | null;
  source: "preparation" | "profile" | "none";
  /** Profile values to offer as a suggestion while the preparation has none. */
  suggestion: { sons: number; daughters: number } | null;
  contradictions: string[];
}

export function childCounts(data: Data): ChildCounts {
  const i = data.testamentPreparation.islamicModel;
  const p = data.inheritanceProfile;
  const prepSons = count(i.sonsCount);
  const prepDaughters = count(i.daughtersCount);
  const profileSons = profileCount(p.sons);
  const profileDaughters = profileCount(p.daughters);
  const profileHasAny = profileSons + profileDaughters > 0;
  const listed = (data.familyMembers ?? []).filter((m) => m.relationType === "kind").length;
  const contradictions: string[] = [];
  const prepComplete = prepSons !== null && prepDaughters !== null;

  if (prepComplete && profileHasAny && (prepSons !== profileSons || prepDaughters !== profileDaughters)) {
    contradictions.push(`Widerspruch: in der Vorbereitung ${prepSons} Söhne und ${prepDaughters} Töchter, im Erbprofil ${profileSons} Söhne und ${profileDaughters} Töchter`);
  }
  const total = prepComplete ? prepSons + prepDaughters : profileHasAny ? profileSons + profileDaughters : null;
  if (listed > 0 && total !== null && listed > total) {
    contradictions.push(`Widerspruch: in „Familie & Kontakte“ ${listed === 1 ? "ist 1 Kind" : `sind ${listed} Kinder`} eingetragen, angegeben ${total === 1 ? "ist 1 Kind" : `sind ${total} Kinder`}`);
  }

  if (prepComplete) return { sons: prepSons, daughters: prepDaughters, source: "preparation", suggestion: null, contradictions };
  const suggestion = profileHasAny ? { sons: profileSons, daughters: profileDaughters } : null;
  if (profileHasAny) return { sons: profileSons, daughters: profileDaughters, source: "profile", suggestion, contradictions };
  return { sons: null, daughters: null, source: "none", suggestion, contradictions };
}
