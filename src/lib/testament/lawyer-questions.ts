import type { AmanahOrdnerData } from "@/lib/domain/types";
import { toIsoDate } from "@/lib/utils/date-input";

/**
 * Questions to take to a lawyer or notary — derived deterministically from the answers.
 * These are questions, never legal answers. The norm references (legal classification) are not here: they live in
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
  const hasChildren = p.sons + p.daughters > 0 || data.familyMembers.some((m) => m.relationType === "kind");
  const minorChildren = data.familyMembers.some((m) => m.relationType === "kind" && isMinor(m.birthDate));
  const w = data.testamentPreparation.personalWishes;
  const q: LawyerQuestion[] = [];

  q.push({ id: "form", question: "Welche Form ist für mein Testament die richtige – eigenhändig oder notariell?" });
  if (i.wantsIslamicDistribution === "ja" || i.wantsIslamicDistribution === "unsicher") {
    q.push({ id: "islamic", question: "Wie kann mein Wunsch nach islamischer Verteilung in konkrete, wirksame Regelungen übersetzt werden?" });
    q.push({ id: "pflichtteil", question: "Welche Pflichtteilsansprüche könnten bei einer islamischen Verteilung entstehen?" });
  }
  if (f.maritalStatus === "verheiratet") {
    q.push({ id: "regime", question: "Wie wirkt sich unser Güterstand auf den Erbteil meines Ehepartners aus?" });
  }
  // Joint will: asked for married, widowed and divorced people (binding after death, § 2271 Abs. 2 BGB).
  const jointWillPossible = f.jointWillWithSpouse === "ja" || f.jointWillWithSpouse === "unsicher";
  if (f.maritalStatus === "verheiratet" && f.jointWillWithSpouse !== "nein") {
    q.push({ id: "joint", question: "Bindet mich ein gemeinsames Testament oder ein Erbvertrag mit meinem Ehepartner?" });
  }
  const boundAfterDeath = f.maritalStatus === "verwitwet" && jointWillPossible;
  if (boundAfterDeath) {
    q.push({ id: "joint-widowed", question: "Bin ich nach dem Tod meines Ehepartners an unser gemeinsames Testament oder unseren Erbvertrag gebunden, und darf ich überhaupt noch neu verfügen?" });
  }
  if (f.maritalStatus === "geschieden" && jointWillPossible) {
    q.push({ id: "joint-divorced", question: "Gilt unser gemeinsames Testament oder unser Erbvertrag nach der Scheidung noch, ganz oder teilweise?" });
  }
  if (f.existingWill !== "nein") {
    q.push(
      boundAfterDeath
        ? { id: "existing", question: "Was gilt für mein bisheriges Testament, und kann ich es trotz einer möglichen Bindung noch ändern?", normId: "existing-bindung" }
        : { id: "existing", question: "Was passiert mit meinem bisherigen Testament, und wie widerrufe ich es?" }
    );
  }
  const nationalities = parseCitizenships(f.citizenships);
  if (f.habitualResidence === "ausland" || nationalities.multiple || nationalities.foreign) {
    q.push({ id: "international", question: "Welches Erbrecht gilt für mich, und ist eine Rechtswahl sinnvoll oder überhaupt möglich?" });
  }
  const treatyCountries = [...new Set([...nationalities.treaty, ...treatyCountriesIn(f.assetsAbroad === "ja" ? f.assetsAbroadCountries : "")])];
  if (treatyCountries.length > 0) {
    q.push({
      id: "treaty",
      question: `Gilt für mich ein Staatsvertrag mit ${treatyCountries.join(" oder ")}, der der EU-Erbrechtsverordnung vorgeht, und was bedeutet das für Rechtswahl und Testament?`,
    });
  }
  if (f.assetsAbroad === "ja") q.push({ id: "abroad", question: `Welche Regeln gelten für mein Vermögen im Ausland${f.assetsAbroadCountries ? ` (${f.assetsAbroadCountries})` : ""}?` });
  if (f.businessInterests === "ja") q.push({ id: "business", question: "Was muss für meine Unternehmensbeteiligung geregelt werden?" });
  if (f.differentReligionRelatives === "ja" || p.nonMuslimRelatives) {
    q.push({ id: "religion", question: "Wie werden Angehörige mit anderer Religion nach deutschem Recht und nach meinen Wünschen berücksichtigt?" });
  }
  if (p.stepchildren || p.fosterChildren) q.push({ id: "step", question: "Wie kann ich Stief- oder Pflegekinder bedenken?" });
  if (f.minorChildren === "ja" || minorChildren || (hasChildren && data.familyMembers.some((m) => m.roles?.includes("vormund_wunsch")))) {
    q.push({ id: "guardian", question: "Wie benenne ich wirksam einen Vormund für meine minderjährigen Kinder, und wie schließe ich jemanden aus?" });
  }
  if (w.executorWish === "ja" || w.executorWish === "unsicher") {
    q.push({ id: "executor", question: "Ist für mich eine Testamentsvollstreckung sinnvoll, und was müsste ich dafür regeln?" });
  }
  if (i.adoptedChildren === "ja") q.push({ id: "adopted", question: "Wie werden meine adoptierten Kinder nach deutschem Recht und nach meinen Wünschen berücksichtigt?" });
  if (i.moreThanOneSpouse === "ja") q.push({ id: "spouses", question: "Wie wird meine familiäre Situation mit mehr als einer Ehe rechtlich behandelt?" });
  if (w.bequests.length > 0) {
    q.push({ id: "bequests", question: "Wie lassen sich meine Wünsche an einzelne Personen und Einrichtungen umsetzen, und sind sie so bestimmt genug?" });
    if (w.bequests.some((b) => b.kind === "percent")) {
      q.push({ id: "bequest-percent", question: "Worauf beziehen sich meine Prozentangaben, und macht ein Anteil am Vermögen die Person zum Erben statt zum Vermächtnisnehmer?" });
    }
    if (w.bequests.some((b) => b.alsoHeir === "ja" || b.alsoHeir === "unsicher")) {
      q.push({ id: "bequest-heir", question: "Was gilt, wenn eine bedachte Person auch Erbe wird?" });
    }
  }
  if (w.charitableWishes.trim() || w.bequests.some((b) => b.beneficiaryKind === "organisation")) {
    q.push({ id: "charity", question: "Wie setze ich ein Vermächtnis an eine gemeinnützige Organisation um?" });
  }
  q.push({ id: "storage", question: "Soll mein Testament amtlich verwahrt werden?" });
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
