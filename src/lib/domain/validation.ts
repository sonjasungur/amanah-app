import { moduleConfigs } from "@/lib/modules/config";
import type { AmanahOrdnerData, InheritanceProfile, ModuleId } from "./types";
import { hasGhuslKafanContent } from "@/lib/vorsorge/ghusl-kafan-wishes";
import { burialDecision } from "@/lib/vorsorge/burial-decision";
import { directiveStatus, hasTreatmentWishes, hasReligiousMedicalWishes } from "@/lib/vorsorge/medical-wishes";

/**
 * Fields whose state is computed from the new structure and the old answers together (Fable M4),
 * with the same rules as the area status of the guided Vorsorge (lib/vorsorge/areas.ts).
 */
export const COMPUTED_FIELDS: Record<string, { label: string; filled: (d: AmanahOrdnerData) => boolean }> = {
  "computed:ghuslKafan": { label: "Wünsche zu Ghusl und Kafan", filled: (d) => hasGhuslKafanContent(d) },
  // AP22 EA-08: choices and the person's own words count alike.
  "computed:medicalTreatment": { label: "Wünsche zur Behandlung", filled: (d) => hasTreatmentWishes(d.medicalWishes) },
  "computed:medicalReligious": { label: "Religiöse Wünsche bei Krankheit", filled: (d) => hasReligiousMedicalWishes(d.medicalWishes) },
  "computed:barzakhFirstCheck": { label: "Was die Familie zuerst prüfen soll", filled: (d) => Boolean(d.barzakhPlan.firstChecks?.length || d.barzakhPlan.familyFirstCheck?.trim()) },
  "computed:burial": { label: "Ort der Beisetzung", filled: (d) => burialDecision(d).first.kind !== "" || Boolean(d.burialPreference?.cityPlz?.trim()) },
};

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ModuleProgress {
  moduleId: ModuleId;
  percent: number;
  missingRequired: string[];
  warnings: string[];
}

export function getNestedValue(obj: AmanahOrdnerData | Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function isFieldFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if ("name" in obj) return Boolean((obj.name as string)?.trim());
    return Object.values(obj).some((v) => isFieldFilled(v));
  }
  return false;
}

function getFieldsForModule(mod: (typeof moduleConfigs)[number], kind: "critical" | "required" | "warning"): string[] {
  if (kind === "critical") return mod.criticalFields;
  if (kind === "required") return mod.requiredFields ?? mod.criticalFields;
  return mod.warningFields ?? [];
}

export function getModuleProgress(data: AmanahOrdnerData, moduleId: ModuleId): ModuleProgress {
  const mod = moduleConfigs.find((m) => m.id === moduleId);
  if (!mod) {
    return { moduleId, percent: 0, missingRequired: [], warnings: [] };
  }

  const requiredFields = getFieldsForModule(mod, "required");
  const warningFields = getFieldsForModule(mod, "warning");

  const missingRequired: string[] = [];
  const warnings: string[] = [];

  let filled = 0;
  for (const field of requiredFields) {
    const computed = COMPUTED_FIELDS[field];
    if (computed ? computed.filled(data) : isFieldFilled(getNestedValue(data, field))) {
      filled++;
    } else {
      missingRequired.push(field);
    }
  }

  for (const field of warningFields) {
    const value = getNestedValue(data, field);
    if (!isFieldFilled(value)) {
      warnings.push(field);
    }
  }

  const percent = requiredFields.length > 0 ? Math.round((filled / requiredFields.length) * 100) : 0;

  return { moduleId, percent, missingRequired, warnings };
}

export function getAllModuleProgress(data: AmanahOrdnerData): ModuleProgress[] {
  return moduleConfigs.map((mod) => getModuleProgress(data, mod.id));
}

export function calculateProgress(data: AmanahOrdnerData): number {
  const all = getAllModuleProgress(data);
  if (all.length === 0) return 0;
  const sum = all.reduce((acc, m) => acc + m.percent, 0);
  return Math.round(sum / all.length);
}

const CRITICAL_LABELS: Record<string, string> = {
  "emergencyCard.emergencyContact1.name": "Notfallkontakt",
  "emergencyCard.hasPatientenverfuegung": "Patientenverfügung-Status",
  "emergencyCard.hasVorsorgevollmacht": "Vorsorgevollmacht-Status",
  "janazahWishes.preferredFuneralDirector": "Gewünschter Bestatter",
  debtsAmanah: "Schulden & Amanah-Liste",
  "powerOfAttorney.authorizedPerson": "Bevollmächtigte Person",
};

export function getCriticalMissing(data: AmanahOrdnerData): string[] {
  const missing: string[] = [];

  if (!data.emergencyCard.emergencyContact1.name) missing.push(CRITICAL_LABELS["emergencyCard.emergencyContact1.name"]);
  // Fable K-N5 / K-M3: the status comes from the document list (also "in Arbeit"), else from the card.
  if (directiveStatus(data) === "") missing.push(CRITICAL_LABELS["emergencyCard.hasPatientenverfuegung"]);
  if (data.emergencyCard.hasVorsorgevollmacht === null) missing.push(CRITICAL_LABELS["emergencyCard.hasVorsorgevollmacht"]);
  if (!data.janazahWishes.preferredFuneralDirector) missing.push(CRITICAL_LABELS["janazahWishes.preferredFuneralDirector"]);
  if (data.debtsAmanah.length === 0) missing.push(CRITICAL_LABELS.debtsAmanah);
  if (!data.powerOfAttorney.authorizedPerson) missing.push(CRITICAL_LABELS["powerOfAttorney.authorizedPerson"]);

  return missing;
}

export function getRecommendedNextStep(data: AmanahOrdnerData): { moduleId: ModuleId | "pdf"; title: string; path: string } {
  const pathMap: Record<string, ModuleId> = {
    krankheit: "krankheit",
    janazah: "janazah",
    testament: "testament",
    "schulden-amanah": "schulden-amanah",
    barzakh: "barzakh",
    familie: "familie",
    complete: "notfallkarte",
  };

  const selected = pathMap[data.selectedPath] || "notfallkarte";
  const mod = moduleConfigs.find((m) => m.id === selected) || moduleConfigs[0];

  const progress = getModuleProgress(data, mod.id);
  if (progress.percent < 100) {
    return { moduleId: mod.id, title: mod.title, path: mod.path };
  }

  const firstIncomplete = moduleConfigs.find((m) => getModuleProgress(data, m.id).percent < 100);

  if (firstIncomplete) {
    return { moduleId: firstIncomplete.id, title: firstIncomplete.title, path: firstIncomplete.path };
  }

  return { moduleId: "pdf", title: "PDF erstellen", path: "/dashboard/pdf" };
}

export function validateImportData(data: AmanahOrdnerData): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!data.userProfile || typeof data.userProfile !== "object") {
    errors.push("userProfile fehlt oder ist ungültig");
  }
  if (!data.emergencyCard || typeof data.emergencyCard !== "object") {
    errors.push("emergencyCard fehlt oder ist ungültig");
  }
  if (!Array.isArray(data.debtsAmanah)) {
    errors.push("debtsAmanah muss ein Array sein");
  }
  if (!Array.isArray(data.digitalLegacy)) {
    errors.push("digitalLegacy muss ein Array sein");
  }

  if (getCriticalMissing(data).length > 0) {
    warnings.push("Import enthält kritische Lücken — bitte zur Orientierung ergänzen und fachlich prüfen lassen.");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export type InheritanceTrafficLight = "green" | "yellow" | "red";

export interface InheritanceCheckResult {
  status: InheritanceTrafficLight;
  warnings: string[];
  recommendations: string[];
}

/**
 * The check only scans a few keywords. Labels must never read as approval:
 * "green" means "nothing flagged", not "legally or religiously in order".
 */
export const INHERITANCE_HINT_LABELS: Record<InheritanceTrafficLight, string> = {
  green: "Keine Auffälligkeiten erkannt",
  yellow: "Klärungsbedarf",
  red: "Möglicher Konflikt mit festen Erbanteilen",
};

export const INHERITANCE_HINT_NOTICE =
  "Automatische Stichwort-Hinweise, keine Prüfung. Sie ersetzen weder Gelehrte noch Anwalt/Notar und sind kein Testament.";

export const INHERITANCE_POINTS_NOTICE =
  "Diese Fragen ergeben sich nur aus deinen Angaben. Sie bewerten deine Wünsche nicht. Ob etwas religiös oder rechtlich passt, klären Gelehrte und Anwalt oder Notar.";

/** Neutral questions for the conversation. Facts only: never reads the free text, never gives a verdict. */
export function inheritanceConversationPoints(profile: InheritanceProfile, central: { hasSadaqaWishes?: boolean } = {}): string[] {
  const points: string[] = [];
  if (profile.desiredWasiyyah.trim()) points.push("Du hast Notizen zur Waṣiyya festgehalten: Wie lassen sie sich religiös und rechtlich einordnen?");
  // Fable N10: Sadaqa Jariya is entered centrally; the old profile note still counts.
  if (central.hasSadaqaWishes || profile.desiredSadaqaJariya.trim()) points.push("Du hast Notizen zur Sadaqa Jariya festgehalten: Was davon lässt sich aus dem Nachlass umsetzen?");
  if (profile.stepchildren) points.push("Du hast Stiefkinder angegeben: Wie sollen sie in deiner Planung berücksichtigt werden?");
  if (profile.fosterChildren) points.push("Du hast Pflegekinder angegeben: Wie sollen sie in deiner Planung berücksichtigt werden?");
  if (profile.nonMuslimRelatives) points.push("Du hast nicht-muslimische Angehörige angegeben: Was gilt für sie?");
  if (profile.foreignProperty) points.push("Du hast Auslandseigentum angegeben: Welches Recht gilt dafür?");
  if (profile.companyGmbH) points.push("Du hast eine Firma oder GmbH angegeben: Was ist für die Nachfolge zu regeln?");
  return points;
}

export function checkInheritance(profile: InheritanceProfile): InheritanceCheckResult {
  const warnings: string[] = [];
  const recommendations: string[] = [];
  let status: InheritanceCheckResult["status"] = "green";

  const wasiyyah = profile.desiredWasiyyah.toLowerCase();

  if (/\balles\b/.test(wasiyyah) || wasiyyah.includes("100%")) {
    warnings.push("Alles an eine Person zu geben passt nach islamischen Erbgrundsätzen nicht zu den festen Erbanteilen (Farāʾiḍ).");
    status = "red";
  }

  if (/\btöchter|\btochter/.test(wasiyyah) && wasiyyah.includes("ausschlie")) {
    warnings.push("Nach islamischen Erbgrundsätzen haben Töchter feste Erbanteile. Nach deutschem Recht kann zudem ein Pflichtteil bestehen.");
    status = "red";
  }

  if (profile.desiredSadaqaJariya && parseFloat(profile.desiredSadaqaJariya.replace(/[^0-9.]/g, "")) > 33) {
    warnings.push("Sadaqa Jariya aus dem Nachlass ist auf maximal ein Drittel (Waṣiyya) begrenzt.");
    if (status !== "red") status = "yellow";
  }

  if (profile.stepchildren && !profile.desiredWasiyyah) {
    recommendations.push("Stiefkinder sind nicht automatisch Pflicht-Erben. Waṣiyya bis 1/3 kann hier helfen — mit Imam/Notar prüfen.");
    if (status === "green") status = "yellow";
  }

  if (profile.nonMuslimRelatives) {
    recommendations.push("Nicht-muslimische Angehörige: Erbschaftsregeln unterscheiden sich. Imam UND Anwalt konsultieren.");
    if (status === "green") status = "yellow";
  }

  if (profile.foreignProperty || profile.companyGmbH) {
    recommendations.push("Auslandseigentum oder GmbH-Anteile erfordern spezialisierte rechtliche Beratung.");
    if (status === "green") status = "yellow";
  }

  if (warnings.length === 0 && recommendations.length === 0) {
    recommendations.push("Grunddaten erfasst. Für eine verbindliche Einschätzung Gelehrte und Anwalt/Notar hinzuziehen.");
  }

  return { status, warnings, recommendations };
}
