import type { AmanahOrdnerData } from "@/lib/domain/types";
import { childCounts } from "@/lib/testament/children";
import { toIsoDate } from "@/lib/utils/date-input";

/**
 * Questions to take to a lawyer or notary — derived deterministically from the answers.
 * These are questions, never legal answers. Norm references point to the topic, not to a result.
 */
export interface LawyerQuestion {
  id: string;
  question: string;
  reference?: string;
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

  q.push({ id: "form", question: "Welche Form ist für mein Testament die richtige – eigenhändig oder notariell?", reference: "§§ 2231, 2232, 2247 BGB" });
  if (i.wantsIslamicDistribution === "ja" || i.wantsIslamicDistribution === "unsicher") {
    q.push({ id: "islamic", question: "Wie kann mein Wunsch nach islamischer Verteilung in konkrete, wirksame Regelungen übersetzt werden?", reference: "Testierfreiheit; Bestimmtheit; § 2065 BGB" });
    q.push({ id: "pflichtteil", question: "Welche Pflichtteilsansprüche könnten bei einer islamischen Verteilung entstehen?", reference: "§§ 2303 ff. BGB" });
  }
  if (f.maritalStatus === "verheiratet") {
    q.push({ id: "regime", question: "Wie wirkt sich unser Güterstand auf den Erbteil meines Ehepartners aus?", reference: "§§ 1371, 1931 BGB" });
  }
  // Joint will: asked for married, widowed and divorced people (binding after death, § 2271 Abs. 2 BGB).
  const jointWillPossible = f.jointWillWithSpouse === "ja" || f.jointWillWithSpouse === "unsicher";
  if (f.maritalStatus === "verheiratet" && f.jointWillWithSpouse !== "nein") {
    q.push({ id: "joint", question: "Bindet mich ein gemeinsames Testament oder ein Erbvertrag mit meinem Ehepartner?", reference: "§§ 2265 ff., 2270, 2271 BGB; § 2289 BGB" });
  }
  const boundAfterDeath = f.maritalStatus === "verwitwet" && jointWillPossible;
  if (boundAfterDeath) {
    q.push({ id: "joint-widowed", question: "Bin ich nach dem Tod meines Ehepartners an unser gemeinsames Testament oder unseren Erbvertrag gebunden, und darf ich überhaupt noch neu verfügen?", reference: "§ 2271 Abs. 2 BGB (Bindungswirkung); §§ 2270, 2289 BGB" });
  }
  if (f.maritalStatus === "geschieden" && jointWillPossible) {
    q.push({ id: "joint-divorced", question: "Gilt unser gemeinsames Testament oder unser Erbvertrag nach der Scheidung noch, ganz oder teilweise?", reference: "§§ 2268, 2077, 2279 BGB" });
  }
  if (f.existingWill !== "nein") {
    q.push(
      boundAfterDeath
        ? { id: "existing", question: "Was gilt für mein bisheriges Testament, und kann ich es trotz einer möglichen Bindung noch ändern?", reference: "§§ 2253 ff., 2271 Abs. 2 BGB" }
        : { id: "existing", question: "Was passiert mit meinem bisherigen Testament, und wie widerrufe ich es?", reference: "§§ 2253 ff. BGB" }
    );
  }
  const nationalities = parseCitizenships(f.citizenships);
  if (f.habitualResidence === "ausland" || nationalities.multiple || nationalities.foreign) {
    q.push({ id: "international", question: "Welches Erbrecht gilt für mich, und ist eine Rechtswahl sinnvoll oder überhaupt möglich?", reference: "EU-Erbrechtsverordnung Art. 21, 22" });
  }
  const treatyCountries = [...new Set([...nationalities.treaty, ...treatyCountriesIn(f.assetsAbroad === "ja" ? f.assetsAbroadCountries : "")])];
  if (treatyCountries.length > 0) {
    q.push({
      id: "treaty",
      question: `Gilt für mich ein Staatsvertrag mit ${treatyCountries.join(" oder ")}, der der EU-Erbrechtsverordnung vorgeht, und was bedeutet das für Rechtswahl und Testament?`,
      reference: "Art. 75 EuErbVO; deutsch-türkisches Nachlassabkommen (1929); deutsch-iranisches Niederlassungsabkommen (1929)",
    });
  }
  if (f.assetsAbroad === "ja") q.push({ id: "abroad", question: `Welche Regeln gelten für mein Vermögen im Ausland${f.assetsAbroadCountries ? ` (${f.assetsAbroadCountries})` : ""}?`, reference: "Nachlassspaltung, Staatsverträge" });
  if (f.businessInterests === "ja") q.push({ id: "business", question: "Was muss für meine Unternehmensbeteiligung geregelt werden?", reference: "Gesellschaftsvertrag" });
  if (f.differentReligionRelatives === "ja" || p.nonMuslimRelatives) {
    q.push({ id: "religion", question: "Wie werden Angehörige mit anderer Religion nach deutschem Recht und nach meinen Wünschen berücksichtigt?", reference: "Pflichtteil; ordre public (Art. 35 EuErbVO)" });
  }
  if (p.stepchildren || p.fosterChildren) q.push({ id: "step", question: "Wie kann ich Stief- oder Pflegekinder bedenken?", reference: "Vermächtnis §§ 2147 ff. BGB" });
  if (f.minorChildren === "ja" || minorChildren || (hasChildren && data.familyMembers.some((m) => m.roles?.includes("vormund_wunsch")))) {
    q.push({ id: "guardian", question: "Wie benenne ich wirksam einen Vormund für meine minderjährigen Kinder, und wie schließe ich jemanden aus?", reference: "§§ 1782, 1783 BGB" });
  }
  if (w.executorWish === "ja" || w.executorWish === "unsicher") {
    q.push({ id: "executor", question: "Ist für mich eine Testamentsvollstreckung sinnvoll, und was müsste ich dafür regeln?", reference: "§§ 2197 ff. BGB" });
  }
  if (i.adoptedChildren === "ja") q.push({ id: "adopted", question: "Wie werden meine adoptierten Kinder nach deutschem Recht und nach meinen Wünschen berücksichtigt?", reference: "Gesetzliche Erbfolge; Pflichtteil" });
  if (i.moreThanOneSpouse === "ja") q.push({ id: "spouses", question: "Wie wird meine familiäre Situation mit mehr als einer Ehe rechtlich behandelt?", reference: "Internationales Familien- und Erbrecht" });
  if (w.bequests.length > 0) {
    q.push({ id: "bequests", question: "Wie lassen sich meine Wünsche an einzelne Personen und Einrichtungen umsetzen, und sind sie so bestimmt genug?", reference: "§§ 2147 ff., 2065 BGB" });
    if (w.bequests.some((b) => b.kind === "percent")) {
      q.push({ id: "bequest-percent", question: "Worauf beziehen sich meine Prozentangaben, und macht ein Anteil am Vermögen die Person zum Erben statt zum Vermächtnisnehmer?", reference: "§ 2087 BGB" });
    }
    if (w.bequests.some((b) => b.alsoHeir === "ja" || b.alsoHeir === "unsicher")) {
      q.push({ id: "bequest-heir", question: "Was gilt, wenn eine bedachte Person auch Erbe wird?", reference: "§ 2150 BGB" });
    }
  }
  if (w.charitableWishes.trim() || w.bequests.some((b) => b.beneficiaryKind === "organisation")) {
    q.push({ id: "charity", question: "Wie setze ich ein Vermächtnis an eine gemeinnützige Organisation um?", reference: "§§ 2147 ff. BGB; Erbschaftsteuer" });
  }
  q.push({ id: "storage", question: "Soll mein Testament amtlich verwahrt werden?", reference: "§ 2248 BGB, Zentrales Testamentsregister" });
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
