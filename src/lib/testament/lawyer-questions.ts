import type { AmanahOrdnerData } from "@/lib/domain/types";
import { childCounts } from "@/lib/testament/children";
import { toIsoDate } from "@/lib/utils/date-input";

/**
 * Questions to take to a lawyer or notary — derived deterministically from the answers.
 * These are questions, never legal answers, and they carry no legal presumption (Owner 02.12.2026, AB-2): what applies
 * is for the law firm to clarify ("klärt die Kanzlei"). The original wording is kept for the law firm dossier
 * (docs/qa/produktion-20261125/ap5-kanzlei/pdf-20261127/ANLAGE-ANWALTSFRAGEN-ORIGINAL.md). The norm references (legal classification) are not here: they live in
 * src/lib/release/erbrecht-inhalte.json (norm.<normId ?? id>) and are delivered by the server only after the
 * subject-area release "recht" (Owner 02.12.2026).
 */
export interface LawyerQuestion {
  id: string;
  question: string;
  /** Key of the norm reference when it differs from id (bound variant of "existing"). */
  normId?: string;
}

export function buildLawyerQuestions(data: Pick<AmanahOrdnerData, "testamentPreparation" | "inheritanceProfile" | "familyMembers">): LawyerQuestion[] {
  const { legalFacts: f, islamicModel: i } = data.testamentPreparation;
  const p = data.inheritanceProfile;
  // Owner decision 01.12.2026: the direct counts of the preparation count as well (Fable M5).
  const counted = childCounts(data);
  const hasChildren = (counted.sons ?? 0) + (counted.daughters ?? 0) > 0 || p.sons + p.daughters > 0 || data.familyMembers.some((m) => m.relationType === "kind");
  const minorChildren = data.familyMembers.some((m) => m.relationType === "kind" && isMinor(m.birthDate));
  const w = data.testamentPreparation.personalWishes;
  const q: LawyerQuestion[] = [];

  q.push({ id: "form", question: "In welcher Form soll ich mein Testament errichten?" });
  if (i.wantsIslamicDistribution === "ja" || i.wantsIslamicDistribution === "unsicher") {
    q.push({ id: "islamic", question: "Wie lässt sich mein Wunsch nach islamischer Verteilung umsetzen?" });
    q.push({ id: "pflichtteil", question: "Können Angehörige Ansprüche haben, die eine islamische Verteilung berühren?" });
  }
  if (f.maritalStatus === "verheiratet") {
    q.push({ id: "regime", question: "Spielt unser Güterstand für das Erbe meines Ehepartners eine Rolle?" });
  }
  // Joint will: asked for married, widowed and divorced people (binding after death, § 2271 Abs. 2 BGB).
  const jointWillPossible = f.jointWillWithSpouse === "ja" || f.jointWillWithSpouse === "unsicher";
  if (f.maritalStatus === "verheiratet" && f.jointWillWithSpouse !== "nein") {
    q.push({ id: "joint", question: "Was bedeutet ein gemeinsames Testament oder ein Erbvertrag mit meinem Ehepartner für mich?" });
  }
  const boundAfterDeath = f.maritalStatus === "verwitwet" && jointWillPossible;
  if (boundAfterDeath) {
    q.push({ id: "joint-widowed", question: "Was bedeutet unser gemeinsames Testament oder unser Erbvertrag für mich nach dem Tod meines Ehepartners, und kann ich noch neu verfügen?" });
  }
  if (f.maritalStatus === "geschieden" && jointWillPossible) {
    q.push({ id: "joint-divorced", question: "Was gilt nach der Scheidung für unser gemeinsames Testament oder unseren Erbvertrag?" });
  }
  if (f.existingWill !== "nein") {
    q.push(
      boundAfterDeath
        ? { id: "existing", question: "Was gilt für mein bisheriges Testament, und kann ich es noch ändern?", normId: "existing-bindung" }
        : { id: "existing", question: "Was gilt für mein bisheriges Testament, und wie kann ich es ändern oder aufheben?" }
    );
  }
  const nationalities = parseCitizenships(f.citizenships);
  if (f.habitualResidence === "ausland" || nationalities.multiple || nationalities.foreign) {
    q.push({ id: "international", question: "Welches Recht gilt für meinen Nachlass, und kann ich es wählen?" });
  }
  const treatyCountries = [...new Set([...nationalities.treaty, ...treatyCountriesIn(f.assetsAbroad === "ja" ? f.assetsAbroadCountries : "")])];
  if (treatyCountries.length > 0) {
    q.push({
      id: "treaty",
      question: `Spielt ein Abkommen mit ${treatyCountries.join(" oder ")} für meinen Nachlass eine Rolle?`,
    });
  }
  if (f.assetsAbroad === "ja") q.push({ id: "abroad", question: `Was gilt für mein Vermögen im Ausland${f.assetsAbroadCountries ? ` (${f.assetsAbroadCountries})` : ""}?` });
  if (f.businessInterests === "ja") q.push({ id: "business", question: "Ist für meine Unternehmensbeteiligung etwas zu regeln?" });
  if (f.differentReligionRelatives === "ja" || p.nonMuslimRelatives) {
    q.push({ id: "religion", question: "Was gilt für Angehörige mit anderer Religion – nach deutschem Recht und nach meinen Wünschen?" });
  }
  if (p.stepchildren || p.fosterChildren) q.push({ id: "step", question: "Kann ich Stief- oder Pflegekinder bedenken, und wie?" });
  if (f.minorChildren === "ja" || minorChildren || (hasChildren && data.familyMembers.some((m) => m.roles?.includes("vormund_wunsch")))) {
    q.push({ id: "guardian", question: "Wie kann ich einen Vormund für meine minderjährigen Kinder benennen oder jemanden ausschließen?" });
  }
  if (w.executorWish === "ja" || w.executorWish === "unsicher") {
    q.push({ id: "executor", question: "Ist für mich eine Testamentsvollstreckung sinnvoll?" });
  }
  if (i.adoptedChildren === "ja") q.push({ id: "adopted", question: "Was gilt für meine adoptierten Kinder – nach deutschem Recht und nach meinen Wünschen?" });
  if (i.moreThanOneSpouse === "ja") q.push({ id: "spouses", question: "Was gilt für meine familiäre Situation mit mehr als einer Ehe?" });
  if (w.bequests.length > 0) {
    q.push({ id: "bequests", question: "Wie lassen sich meine Wünsche an einzelne Personen und Einrichtungen umsetzen?" });
    if (w.bequests.some((b) => b.kind === "percent")) {
      q.push({ id: "bequest-percent", question: "Worauf beziehen sich meine Prozentangaben, und was bedeuten sie?" });
    }
    if (w.bequests.some((b) => b.alsoHeir === "ja" || b.alsoHeir === "unsicher")) {
      q.push({ id: "bequest-heir", question: "Was gilt, wenn eine bedachte Person auch zu den Erben gehört?" });
    }
  }
  if (w.charitableWishes.trim() || w.bequests.some((b) => b.beneficiaryKind === "organisation")) {
    q.push({ id: "charity", question: "Wie kann ich eine gemeinnützige Organisation bedenken?" });
  }
  q.push({ id: "storage", question: "Wo und wie sollte mein Testament aufbewahrt werden?" });
  return q;
}

const GERMAN = /^(deutsch\w*|deutschland|german\w*|de)$/;
const TREATY: { name: string; pattern: RegExp }[] = [
  { name: "der Türkei", pattern: /t(ü|ue|u)rk|^tr$/ },
  { name: "dem Iran", pattern: /iran|persi/ },
];

/**
 * Reads the free-text citizenship answer robustly: "deutsch-türkisch", "Deutsch, Türkisch",
 * "deutsch und iranisch", "doppelte Staatsangehörigkeit" — case, hyphen, comma, slash, "und"/"sowie".
 */
export function parseCitizenships(raw: string): { parts: string[]; multiple: boolean; foreign: boolean; treaty: string[] } {
  const text = (raw ?? "").toLowerCase().trim();
  const parts = text
    .split(/[,;/&+|\n]|\s+-\s+|-|\bund\b|\bsowie\b|\bauch\b|\bor\b|\band\b/)
    .map((c) => c.replace(/staatsangehörigkeit(en)?|staatsbürger(in|schaft)?|nationalität/g, "").replace(/[().]/g, "").trim())
    .filter(Boolean);
  const multiple = parts.length > 1 || /doppel|mehrere|zwei staats|mehrfach/.test(text);
  const foreign = parts.some((c) => !GERMAN.test(c) && !/doppel|mehrere|mehrfach|zwei/.test(c));
  const treaty = TREATY.filter((t) => parts.some((c) => t.pattern.test(c))).map((t) => t.name);
  return { parts, multiple, foreign, treaty };
}

function treatyCountriesIn(countries: string): string[] {
  const text = (countries ?? "").toLowerCase();
  return TREATY.filter((t) => t.pattern.test(text)).map((t) => t.name);
}

function isMinor(birthDate?: string): boolean {
  const iso = birthDate ? toIsoDate(birthDate) : null;
  if (!iso) return false;
  const born = new Date(iso);
  if (Number.isNaN(born.getTime())) return false;
  const eighteen = new Date(born);
  eighteen.setFullYear(born.getFullYear() + 18);
  return eighteen > new Date();
}
