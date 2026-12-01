import { printSafe } from "@/lib/validation/secret-guard";
import type { AmanahOrdnerData, BarzakhFirstCheck, BarzakhPlan, CareDirective, CareHousingChoice } from "@/lib/domain/types";

/**
 * AP22 EA-01.2 / Fable 1-M1: Betreuung and Barzakh with choices instead of open free text, where the
 * Datenlandkarte asks for it. Old free texts stay in their fields (now "weitere Hinweise") or are shown
 * as "Früher eingetragen"; nothing is dropped.
 */

export const CARE_HOUSING_LABELS: Record<CareHousingChoice, string> = {
  home: "So lange wie möglich zu Hause",
  with_family: "Bei Angehörigen",
  facility_muslim: "In einer Pflegeeinrichtung, möglichst mit Angebot für Muslime",
  facility_ok: "Eine Pflegeeinrichtung ist für mich in Ordnung",
  undecided: "Noch nicht festgelegt",
};

/** What the family should check first. Each item points to the place where it is entered. */
export const BARZAKH_FIRST_CHECKS: Record<BarzakhFirstCheck, { label: string; href: string }> = {
  debts_amanah: { label: "Schulden und Amanah", href: "/dashboard/schulden-amanah" },
  will_wasiyya: { label: "Testament und Waṣiyya", href: "/dashboard/testament" },
  documents: { label: "Wichtige Dokumente und ihre Ablageorte", href: "/dashboard/dokumente" },
  digital: { label: "Digitaler Nachlass", href: "/dashboard/digitaler-nachlass" },
  insurance: { label: "Versicherungen (z. B. Lebens- oder Sterbegeldversicherung)", href: "/dashboard/dokumente" },
  contracts: { label: "Laufende Verträge und Abos", href: "/dashboard/dokumente" },
  sadaqa: { label: "Sadaqa Jariya", href: "/dashboard/sadaqa-jariya" },
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const HOUSING = Object.keys(CARE_HOUSING_LABELS) as CareHousingChoice[];
const CHECKS = Object.keys(BARZAKH_FIRST_CHECKS) as BarzakhFirstCheck[];

export function normalizeCareDirective(c: CareDirective): CareDirective {
  const { careHousing, excludedGuardianId, ...rest } = c;
  const housing = HOUSING.includes(careHousing as CareHousingChoice) ? (careHousing as CareHousingChoice) : undefined;
  const id = typeof excludedGuardianId === "string" && excludedGuardianId ? excludedGuardianId.slice(0, 100) : undefined;
  return { ...rest, ...(housing ? { careHousing: housing } : {}), ...(id ? { excludedGuardianId: id } : {}) };
}

export function normalizeBarzakhPlan(b: BarzakhPlan): BarzakhPlan {
  const { firstChecks, ...rest } = b;
  const checks = Array.isArray(firstChecks) ? CHECKS.filter((c) => firstChecks.includes(c)) : undefined;
  return checks && checks.length ? { ...rest, firstChecks: checks } : rest;
}

const safe = (v: unknown): string | null => printSafe(text(v));

export function excludedGuardianName(data: Pick<AmanahOrdnerData, "careDirective" | "familyMembers">): string | null {
  const c = data.careDirective;
  const member = c.excludedGuardianId ? (data.familyMembers ?? []).find((m) => m.id === c.excludedGuardianId) : undefined;
  return safe(member?.name || c.excludedGuardian);
}

/** Rows for every output. The religious wishes of "Krankheit" are printed there, not repeated here. */
export function careDirectiveRows(data: Pick<AmanahOrdnerData, "careDirective" | "familyMembers">): [string, string | null][] {
  const c = data.careDirective;
  return [
    ["Gewünschter Betreuer", safe(c.preferredGuardian)],
    ["Nicht gewünscht", excludedGuardianName(data)],
    ["Wohnen bei Pflegebedarf", c.careHousing ? CARE_HOUSING_LABELS[c.careHousing] : null],
    ["Weitere Wünsche zu Pflege und Wohnen", safe(c.careHousingWishes)],
    ["Weitere religiöse Wünsche für die Betreuung", safe(c.religiousWishes)],
    ["Hinweise zu Sprache und Familie", safe(c.languageFamilyNotes)],
  ];
}
