import type { TestamentPreparation } from "@/lib/domain/types";

/** One question per step. Parts are kept strictly separate (wishes / Islamic model / German law facts). */
export type PreparationPart = "personalWishes" | "islamicModel" | "legalFacts";

export interface PreparationStep {
  id: string;
  part: PreparationPart;
  field: string;
  question: string;
  help?: string;
  type: "choice" | "text" | "textarea" | "bequests" | "count";
  options?: { value: string; label: string }[];
}

const YES_NO_UNSURE = [
  { value: "ja", label: "Ja" },
  { value: "nein", label: "Nein" },
  { value: "unsicher", label: "Weiß ich nicht" },
];

export const PART_LABELS: Record<PreparationPart, string> = {
  personalWishes: "Persönliche Wünsche",
  islamicModel: "Islamische Erbwünsche",
  legalFacts: "Angaben für das deutsche Recht",
};

export const PREPARATION_STEPS: PreparationStep[] = [
  { id: "marital", part: "legalFacts", field: "maritalStatus", question: "Wie ist dein Familienstand?", type: "choice", options: [
    { value: "ledig", label: "Ledig" }, { value: "verheiratet", label: "Verheiratet" }, { value: "geschieden", label: "Geschieden" }, { value: "verwitwet", label: "Verwitwet" },
  ] },
  { id: "regime", part: "legalFacts", field: "propertyRegime", question: "Welcher Güterstand gilt in deiner Ehe?", help: "Ohne Ehevertrag ist es in Deutschland meist die Zugewinngemeinschaft. Der Güterstand beeinflusst, was dein Ehepartner erbt.", type: "choice", options: [
    { value: "zugewinn", label: "Zugewinngemeinschaft (kein Ehevertrag)" }, { value: "guetertrennung", label: "Gütertrennung" }, { value: "guetergemeinschaft", label: "Gütergemeinschaft" }, { value: "unbekannt", label: "Weiß ich nicht" },
  ] },
  { id: "citizenship", part: "legalFacts", field: "citizenships", question: "Welche Staatsangehörigkeit(en) hast du?", help: "Wichtig, weil bei mehreren Staatsangehörigkeiten unterschiedliches Erbrecht in Frage kommen kann. Bitte alle nennen, z. B. „deutsch, türkisch“. Für die Türkei und den Iran können besondere Abkommen gelten.", type: "text" },
  { id: "residence", part: "legalFacts", field: "habitualResidence", question: "Wo lebst du überwiegend?", help: "Für Erbfälle in der EU zählt meist der Ort, an dem man gewöhnlich lebt.", type: "choice", options: [
    { value: "deutschland", label: "In Deutschland" }, { value: "ausland", label: "Im Ausland" },
  ] },
  { id: "existingWill", part: "legalFacts", field: "existingWill", question: "Hast du schon ein Testament?", type: "choice", options: YES_NO_UNSURE },
  { id: "jointWill", part: "legalFacts", field: "jointWillWithSpouse", question: "Gibt es ein gemeinsames Testament oder einen Erbvertrag mit deinem Ehepartner oder früheren Ehepartner?", help: "Zum Beispiel ein „Berliner Testament“. Gemeinsame Testamente können dich binden – auch nach dem Tod des Ehepartners. Das sollte ein Anwalt oder Notar prüfen.", type: "choice", options: YES_NO_UNSURE },
  { id: "realEstate", part: "legalFacts", field: "realEstateGermany", question: "Besitzt du Immobilien in Deutschland?", type: "choice", options: YES_NO_UNSURE },
  { id: "abroad", part: "legalFacts", field: "assetsAbroad", question: "Hast du Vermögen oder Immobilien im Ausland?", type: "choice", options: YES_NO_UNSURE },
  { id: "abroadCountries", part: "legalFacts", field: "assetsAbroadCountries", question: "In welchen Ländern?", type: "text" },
  { id: "business", part: "legalFacts", field: "businessInterests", question: "Bist du an einem Unternehmen beteiligt?", type: "choice", options: YES_NO_UNSURE },
  { id: "religion", part: "legalFacts", field: "differentReligionRelatives", question: "Gibt es nahe Angehörige mit anderer Religion?", help: "Das kann islamrechtlich und nach deutschem Recht unterschiedliche Folgen haben. Ṣaḥīḥ al-Buḫārī 6764: Der Muslim beerbt nicht den Nichtmuslim und der Nichtmuslim nicht den Muslim.", type: "choice", options: YES_NO_UNSURE },
  { id: "minorChildren", part: "legalFacts", field: "minorChildren", question: "Hast du minderjährige Kinder?", type: "choice", options: YES_NO_UNSURE },
  { id: "islamicWish", part: "islamicModel", field: "wantsIslamicDistribution", question: "Möchtest du, dass dein Nachlass nach islamischen Erbgrundsätzen verteilt wird?", help: "Das wird nur wirksam, wenn es in einem formgültigen Testament konkret geregelt ist. Diese Frage hilft, das Gespräch mit Anwalt oder Notar vorzubereiten.", type: "choice", options: YES_NO_UNSURE },
  { id: "school", part: "islamicModel", field: "preferredSchool", question: "Folgst du einer Rechtsschule?", type: "choice", options: [
    { value: "hanafi", label: "Hanafitisch" }, { value: "maliki", label: "Malikitisch" }, { value: "shafii", label: "Schafiitisch" }, { value: "hanbali", label: "Hanbalitisch" }, { value: "unsicher", label: "Weiß ich nicht" },
  ] },
  { id: "gender", part: "islamicModel", field: "ownGender", question: "Bist du …", help: "Die Erbanteile des Ehepartners hängen davon ab (Qurʾān 4:12).", type: "choice", options: [
    { value: "female", label: "eine Frau" }, { value: "male", label: "ein Mann" },
  ] },
  { id: "hasChildren", part: "islamicModel", field: "hasChildren", question: "Hast du lebende Kinder (Söhne oder Töchter)?", help: "Ohne klare Antwort wird nichts gerechnet.", type: "choice", options: YES_NO_UNSURE },
  // Owner decision 01.12.2026: the number of sons and daughters is asked here directly (lib/testament/children.ts).
  { id: "sonsCount", part: "islamicModel", field: "sonsCount", question: "Wie viele lebende Söhne hast du?", help: "Auch 0 ist eine Antwort. Steht im Erbprofil schon eine Zahl, wird sie dir vorgeschlagen.", type: "count" },
  { id: "daughtersCount", part: "islamicModel", field: "daughtersCount", question: "Wie viele lebende Töchter hast du?", help: "Auch 0 ist eine Antwort. Steht im Erbprofil schon eine Zahl, wird sie dir vorgeschlagen.", type: "count" },
  { id: "father", part: "islamicModel", field: "fatherAlive", question: "Lebt dein Vater?", type: "choice", options: YES_NO_UNSURE },
  { id: "mother", part: "islamicModel", field: "motherAlive", question: "Lebt deine Mutter?", type: "choice", options: YES_NO_UNSURE },
  { id: "grandparents", part: "islamicModel", field: "grandparentsAlive", question: "Lebt einer deiner Großeltern?", type: "choice", options: YES_NO_UNSURE },
  { id: "grandchildren", part: "islamicModel", field: "grandchildrenViaDeceasedSon", question: "Hast du Enkel von einem bereits verstorbenen Sohn?", type: "choice", options: YES_NO_UNSURE },
  { id: "halfSiblings", part: "islamicModel", field: "halfSiblings", question: "Hast du Halbgeschwister?", type: "choice", options: YES_NO_UNSURE },
  { id: "adoptedChildren", part: "islamicModel", field: "adoptedChildren", question: "Hast du adoptierte Kinder?", help: "Wird für das deutsche Recht und die islamische Modellinformation getrennt betrachtet.", type: "choice", options: YES_NO_UNSURE },
  { id: "moreThanOneSpouse", part: "islamicModel", field: "moreThanOneSpouse", question: "Bist du mit mehr als einer Person verheiratet, auch nach ausländischem Recht?", type: "choice", options: YES_NO_UNSURE },
  { id: "otherRelatives", part: "islamicModel", field: "otherRelatives", question: "Leben Kinder deiner Brüder, Brüder deines Vaters oder deren Söhne?", type: "choice", options: YES_NO_UNSURE },
  { id: "expectedChild", part: "islamicModel", field: "expectedChild", question: "Wird in deiner Familie gerade ein Kind erwartet, das erben könnte – zum Beispiel weil du oder deine Ehefrau schwanger ist?", help: "Solche Fälle werden nicht gerechnet, sondern fachlich geklärt.", type: "choice", options: YES_NO_UNSURE },
  { id: "unclearParentage", part: "islamicModel", field: "unclearParentage", question: "Gibt es ein Kind, das außerhalb einer Ehe geboren wurde, oder ist bei einem Kind die Abstammung nicht geklärt?", help: "Das klärt eine Fachperson, nicht die App.", type: "choice", options: YES_NO_UNSURE },
  { id: "missingRelative", part: "islamicModel", field: "missingRelative", question: "Gilt ein naher Angehöriger als verschollen, oder ist sein Aufenthalt seit langer Zeit unbekannt?", type: "choice", options: YES_NO_UNSURE },
  { id: "otherSpecialCircumstances", part: "islamicModel", field: "otherSpecialCircumstances", question: "Gibt es sonst besondere Umstände, die das Erbe betreffen könnten?", help: "Zum Beispiel: ein Kind, dessen Geschlecht nicht eindeutig bestimmt ist; ein Angehöriger, von dem dir ernsthafte Gewalt droht; oder nahe Angehörige, mit denen du häufig gemeinsam reist, sodass ein gleichzeitiger Tod möglich ist. Du musst nichts erklären – ein „Ja“ genügt, damit der Fall fachlich geklärt wird.", type: "choice", options: YES_NO_UNSURE },
  { id: "wishes", part: "personalWishes", field: "wishes", question: "Was ist dir für deinen Nachlass persönlich wichtig?", help: "Zum Beispiel bestimmte Gegenstände für bestimmte Personen.", type: "textarea" },
  // Fable N9 / D-16: Sadaqa Jariya wishes are entered centrally and shown in this step; here only additional notes for the talk.
  { id: "charity", part: "personalWishes", field: "charitableWishes", question: "Möchtest du für das Gespräch zusätzlich etwas zu wohltätigen Zwecken festhalten?", help: "Deine Sadaqa-Jariya-Wünsche stehen an einem Ort und werden hier angezeigt. Hier nur, was der Anwalt oder Notar zusätzlich wissen sollte.", type: "textarea" },
  { id: "bequests", part: "personalWishes", field: "bequests", question: "Möchtest du bestimmten Personen oder Einrichtungen etwas zukommen lassen?", help: "Nur als Wunsch für das Gespräch. Damit wird nichts vermacht. Ob und wie es sich umsetzen lässt, klären Anwalt oder Notar.", type: "bequests" },
  { id: "executorWish", part: "personalWishes", field: "executorWish", question: "Wünschst du dir jemanden, der die Abwicklung deines Nachlasses übernimmt (Testamentsvollstreckung)?", help: "Nur als Frage für das Gespräch. Eingesetzt wird damit niemand.", type: "choice", options: YES_NO_UNSURE },
  { id: "executorPerson", part: "personalWishes", field: "executorPerson", question: "Wen wünschst du dir dafür?", type: "text" },
  { id: "guardianPerson", part: "personalWishes", field: "guardianPerson", question: "Wen wünschst du dir als Vormund für deine minderjährigen Kinder?", help: "Eine Person oder ein Ehepaar. Nur als Wunsch für das Gespräch: Wirksam wird eine Benennung erst in einer formgültigen letztwilligen Verfügung.", type: "text" },
  { id: "guardianExcluded", part: "personalWishes", field: "guardianExcluded", question: "Gibt es jemanden, der nicht Vormund werden soll?", type: "text" },
];

export function readStepValue(prep: TestamentPreparation, step: PreparationStep): string {
  const value = (prep[step.part] as Record<string, unknown>)[step.field];
  return value === null || value === undefined ? "" : String(value);
}

/** Count steps: a whole number 0–30, or null when the field is emptied. */
export function writeCountValue(prep: TestamentPreparation, step: PreparationStep, raw: string): TestamentPreparation {
  const n = raw.trim() === "" ? null : Number(raw);
  const value = n === null || (Number.isInteger(n) && n >= 0 && n <= 30) ? n : null;
  return { ...prep, [step.part]: { ...prep[step.part], [step.field]: value } };
}

export function writeStepValue(prep: TestamentPreparation, step: PreparationStep, value: string): TestamentPreparation {
  const next = { ...prep, [step.part]: { ...prep[step.part], [step.field]: value } } as TestamentPreparation;
  // Fable M5b: after "nein"/"weiß ich nicht" the hidden child counts are cleared, so nothing stale is read.
  if (step.id === "hasChildren" && value !== "ja") next.islamicModel = { ...next.islamicModel, sonsCount: null, daughtersCount: null };
  return next;
}

/**
 * Fable M5c: the step list changes with the answers. The position is kept by step id: after an answer
 * the next shown step is the one after `fromId` in the new list (offset 1) or `fromId` itself (offset 0).
 */
export function stepIndexAfter(prep: TestamentPreparation, fromId: string, offset: 0 | 1, extra?: StepContext): number {
  const order = PREPARATION_STEPS.map((s) => s.id);
  const relevant = PREPARATION_STEPS.filter((s) => isStepRelevant(prep, s, extra));
  const from = order.indexOf(fromId);
  const at = relevant.findIndex((s) => s.id === fromId);
  if (at >= 0) return Math.min(at + offset, relevant.length);
  // The step itself is no longer shown: continue with the first shown step after it.
  const nextShown = relevant.findIndex((s) => order.indexOf(s.id) > from);
  return nextShown >= 0 ? nextShown : relevant.length;
}

const SCHOOLS = ["hanafi", "maliki", "shafii", "hanbali"];

/**
 * Fable N8: the legal school is asked once. A school from the Janazah wishes is used here, unless the
 * preparation already holds a different school: then nothing is chosen silently, the contradiction is shown.
 */
export function schoolState(prep: TestamentPreparation, janazahSchool: string): { known?: string; conflict?: string } {
  const own = prep.islamicModel.preferredSchool;
  const fromJanazah = SCHOOLS.includes(janazahSchool) ? janazahSchool : "";
  if (fromJanazah && SCHOOLS.includes(own) && own !== fromJanazah) {
    return { conflict: "Widerspruch: In den Janazah-Wünschen und in der Vorbereitung ist eine andere Rechtsschule angegeben. Bitte prüfe beide Angaben." };
  }
  return fromJanazah ? { known: fromJanazah } : {};
}

/** Facts from other areas that decide whether a step is asked (Fable N8: legal school asked once). */
export interface StepContext {
  /** A legal school already chosen in the Janazah wishes (hanafi, maliki, shafii, hanbali). */
  knownSchool?: string;
}

const JOINT_WILL_STATUSES: string[] = ["verheiratet", "verwitwet", "geschieden"];

/** Steps that do not apply are skipped (e.g. property regime when not married). */
export function isStepRelevant(prep: TestamentPreparation, step: PreparationStep, extra?: StepContext): boolean {
  if (step.id === "school" && extra?.knownSchool) return false;
  if (step.id === "regime") return prep.legalFacts.maritalStatus === "verheiratet";
  // A joint will also binds after the spouse's death (§ 2271 Abs. 2 BGB) and may lapse on divorce (§ 2268 BGB).
  if (step.id === "jointWill") return JOINT_WILL_STATUSES.includes(prep.legalFacts.maritalStatus);
  if (step.id === "abroadCountries") return prep.legalFacts.assetsAbroad === "ja";
  if (step.id === "school") return prep.islamicModel.wantsIslamicDistribution !== "nein";
  if (step.id === "moreThanOneSpouse") return prep.legalFacts.maritalStatus === "verheiratet";
  if (step.id === "executorPerson") return prep.personalWishes.executorWish === "ja";
  if (step.id === "guardianPerson" || step.id === "guardianExcluded") return prep.legalFacts.minorChildren === "ja";
  // Dynamic follow-up questions on the children (owner decision 01.12.2026).
  if (step.id === "sonsCount" || step.id === "daughtersCount") return prep.islamicModel.hasChildren === "ja";
  // Fable M5d: hidden after "keine Kinder" only while it is not answered "ja" (then it stays visible as a contradiction).
  if (step.id === "minorChildren") return prep.islamicModel.hasChildren !== "nein" || prep.legalFacts.minorChildren === "ja";
  // Male relatives matter only without a son.
  if (step.id === "otherRelatives") return !(prep.islamicModel.hasChildren === "ja" && (prep.islamicModel.sonsCount ?? 0) > 0);
  return true;
}
