import { printSafe } from "@/lib/validation/secret-guard";
import type {
  AmanahOrdnerData,
  CareGenderChoice,
  ChaplaincyChoice,
  DignityChoice,
  DocumentStatus,
  EndOfLifeReligiousChoice,
  LifeSustainingChoice,
  MedicalWishes,
  MedicalWishesStructured,
  NutritionChoice,
  OrganDonationChoice,
  OrganDonationPriority,
  PainSedationChoice,
  PersonRef,
  PlaceOfDeathChoice,
  ResuscitationChoice,
  VentilationChoice,
} from "@/lib/domain/types";
import { DOCUMENT_STATUS_LABELS, upsertDocument } from "@/lib/vorsorge/documents";
import { describeAreaChoice, holderName, powerOfAttorneyWishes } from "@/lib/vorsorge/power-of-attorney";
import { applyExclusive, normalizePersonRefs, personRefNames } from "@/lib/vorsorge/person-refs";

/**
 * AP22 EA-08 (Abnahmepunkt 8): wishes for serious illness, structured after the research
 * (recherche/KRANKHEIT-PATIENTENVERFUEGUNG.md §6, U1–U10; unreviewed draft, EA-08.3 open).
 *
 * - Wishes only. Every block says "Das ist keine Patientenverfügung" (EA-08.4).
 * - Labels are neutral: the person's own choices, no recommendation. Medical, legal and religious
 *   explanations come only through the ⓘ field help (lib/help, Strang C), which the server releases
 *   only with the preview switch or a documented release.
 * - Nothing is entered twice: the place of the Patientenverfügung lives in documents[] (D-24), the
 *   person for health matters in the power-of-attorney wishes (D-09), people in "Familie & Kontakte".
 * - Old free texts are never changed or dropped. They stay in their fields, are shown as "Früher
 *   eingetragen" and printed until the person deletes them on purpose.
 */

export const NOT_A_DIRECTIVE = "Das ist keine Patientenverfügung.";
/** Usage hint only: the former legal sentence is locked in the register (hinweis.behandlungswuensche-verbindlich). */
export const MEDICAL_WISHES_NOTE =
  "Du hältst hier deine Wünsche fest. Das ist keine Patientenverfügung. Sprich über eine Patientenverfügung mit deiner Ärztin oder deinem Arzt und lass dich bei Bedarf rechtlich beraten.";
export const DOCTOR_CONTACT_NOTE = "Diese Angabe ist keine Vollmacht und keine Entbindung von der Schweigepflicht.";
/** Fable K-M1: printed next to every treatment wish, above all in part 1 of the emergency package. */
export const WISH_SUFFIX = "(Wunsch, keine Patientenverfügung)";
/** Fable K2-N5: own words have no situation of their own; the field asks for it. */
export const FREE_TEXT_SITUATION_HINT = "Bitte die Lage mitbeschreiben, für die der Wunsch gilt (z. B. „wenn Ärzte keine Aussicht auf Besserung mehr sehen“). In eigenen Worten, z. B. auch Ängste oder Erfahrungen, die Ärzte und Familie kennen sollten.";
export const MEDICAL_PACKAGE_NOTE = "Die Wünsche zur Behandlung sind keine Patientenverfügung.";
export const ORGAN_DONATION_NOTE = "Das ist keine Erklärung zur Organspende.";
/** Fable K-M1: the situation belongs to the question and to the printed line. */
export const RESUSCITATION_LEGEND = "Wiederbelebung bei Herz-Kreislauf-Stillstand: In welcher Lage wünschst du sie?";
export const NUTRITION_LEGEND = "Künstliche Ernährung und Flüssigkeit (Sonde, PEG, Infusion), wenn Ärzte keine Aussicht auf Besserung mehr sehen";
export const DIGNITY_NOTE = "Im Notfall kann das nicht immer erfüllt werden.";
export const OPTIONS_UNREVIEWED = "Die Auswahl ist noch nicht fachlich geprüft.";

export const LIFE_SUSTAINING_LABELS: Record<LifeSustainingChoice, string> = {
  all_sensible: "Alles medizinisch Sinnvolle soll getan werden.",
  no_prolonging: "Mein Sterben soll nicht künstlich verlängert werden; Pflege, Zuwendung und Linderung immer.",
  talk_first: "Je nach Lage – zuerst ein Gespräch mit Familie, Ärztin oder Arzt und Imam.",
  unsure: "Ich bin unsicher / möchte das besprechen.",
  no_answer: "Keine Angabe",
};

export const VENTILATION_LABELS: Record<VentilationChoice, string> = {
  yes: "Ja, wenn sie mein Leben verlängern kann.",
  bridge_only: "Ja zur Überbrückung, aber nicht dauerhaft ohne Aussicht auf Besserung.",
  no: "Nein bzw. beenden, wenn keine Aussicht auf Besserung besteht; Linderung der Atemnot immer.",
  talk: "Ich bin unsicher / möchte das besprechen.",
  no_answer: "Keine Angabe",
};

export const NUTRITION_LABELS: Record<NutritionChoice, string> = {
  yes: "Ja, wenn sie mein Leben verlängern kann.",
  relief_only: "Nur zur Linderung von Beschwerden.",
  no_with_care: "Nein, wenn Ärzte keine Aussicht auf Besserung mehr sehen; aber Mundpflege und Hilfe beim Essen und Trinken.",
  talk: "Ich bin unsicher / möchte das besprechen.",
  no_answer: "Keine Angabe",
};

export const RESUSCITATION_LABELS: Record<ResuscitationChoice, string> = {
  yes: "Ja, Wiederbelebung soll in jeder Lage versucht werden.",
  // Fable K2-N1: one option for "yes when unexpected, no without prospect" (the former "no" said the same).
  unexpected_only: "Ja bei unerwarteten Ereignissen (z. B. bei einer Operation); keine Wiederbelebung, wenn Ärzte keine Aussicht auf Besserung mehr sehen.",
  talk: "Ich bin unsicher / möchte das besprechen.",
  no_answer: "Keine Angabe",
};

export const PAIN_SEDATION_LABELS: Record<PainSedationChoice, string> = {
  strong_relief: "Schmerzbehandlung auch mit starken Mitteln",
  stay_awake: "Möglichst ohne Bewusstseinsdämpfung, damit ich beten kann",
  sedation_if_needed: "Wenn nichts anderes hilft, auch Sedierung",
  time_before_sedation: "Vor einer Sedierung Zeit für Šahāda und Abschied",
  // Fable K-M2: no option that presumes a medical fact; side effects are a question for the doctors.
  talk_side_effects: "Über mögliche Nebenwirkungen starker Mittel möchte ich vorher mit Ärzten sprechen",
  talk: "Ich bin unsicher / möchte das besprechen",
};

export const ORGAN_DONATION_LABELS: Record<OrganDonationChoice, string> = {
  yes: "Ja",
  no: "Nein",
  family_with_imam: "Nur nach Rücksprache meiner Familie mit einem Imam",
  undecided: "Noch unentschieden",
};

export const ORGAN_PRIORITY_LABELS: Record<OrganDonationPriority, string> = {
  donation: "Die Organspende",
  directive: "Meine Wünsche zur Behandlung bzw. meine Patientenverfügung",
  unknown: "Weiß ich nicht",
};

export const PLACE_OF_DEATH_LABELS: Record<PlaceOfDeathChoice, string> = {
  home: "Zuhause",
  hospital: "Im Krankenhaus",
  hospice: "Im Hospiz",
  no_preference: "Ist mir nicht wichtig",
  talk: "Ich bin unsicher / möchte das besprechen",
};

export const END_OF_LIFE_RELIGIOUS_LABELS: Record<EndOfLifeReligiousChoice, string> = {
  talqin: "Šahāda leise vorsprechen (Talqīn)",
  qibla: "Ausrichtung zur Qibla, wenn möglich",
  recitation: "Qurʾān-Rezitation",
  call_imam: "Imam oder Seelsorgerin rufen",
  prayer_support: "Gebet so lange wie möglich ermöglichen (Hilfe bei Waschung oder Tayammum, Gebetsrichtung)",
  all_relatives_welcome: "Alle Angehörigen sind willkommen",
  halal_food: "Halal-Ernährung, solange ich esse",
};

export const CHAPLAINCY_LABELS: Record<ChaplaincyChoice, string> = {
  yes: "Ja",
  muslim_only: "Nur muslimische Seelsorge",
  no: "Nein",
};

export const CARE_GENDER_LABELS: Record<CareGenderChoice, string> = {
  women: "Möglichst durch Frauen",
  men: "Möglichst durch Männer",
  any: "Ist mir nicht wichtig",
};

export const DIGNITY_LABELS: Record<DignityChoice, string> = {
  same_gender_doctors: "Untersuchung durch Ärztinnen bzw. Ärzte meines Geschlechts, wenn möglich",
  cover_body: "Bedeckung des Körpers (ʿAura) achten",
  relative_present: "Eine Angehörige bzw. ein Angehöriger soll bei Untersuchungen dabei sein",
};

/** Status of the Patientenverfügung as asked on this page; stored in documents[patientenverfuegung] (D-24). */
export const DIRECTIVE_STATUS_LABELS: Record<DocumentStatus, string> = {
  vorhanden: "Ja, unterschrieben",
  pruefen: "In Arbeit oder muss überprüft werden",
  fehlt: "Nein",
};

/**
 * The 17 field help ids of hilfetexte-krankheit.json (Strang C registry). Every id belongs to exactly
 * one place on the page; the 7 that the research proposed as new fields now have one (Fable 8-H1).
 */
export const MEDICAL_HELP_KEYS = {
  lifeSustainingGeneral: "medicalWishes.lifeSustainingGeneral",
  ventilation: "medicalWishes.ventilation",
  artificialNutrition: "medicalWishes.artificialNutrition",
  resuscitation: "medicalWishes.resuscitation",
  painAndSedation: "medicalWishes.painAndSedation",
  organDonation: "medicalWishes.organDonation",
  placeOfDeath: "medicalWishes.placeOfDeath",
  medicalWishes: "medicalWishes.medicalWishes",
  religiousWishes: "medicalWishes.religiousWishes",
  imamSeelsorge: "medicalWishes.imamSeelsorge",
  dignityBoundaries: "medicalWishes.dignityBoundaries",
  whoSpeaksToDoctors: "medicalWishes.whoSpeaksToDoctors",
  documentLocation: "medicalWishes.documentLocation",
  hasPatientenverfuegung: "emergencyCard.hasPatientenverfuegung",
  openQuestionsDoctor: "medicalWishes.openQuestionsDoctor",
  openQuestionsLawyer: "medicalWishes.openQuestionsLawyer",
  openQuestionsImam: "medicalWishes.openQuestionsImam",
} as const;

const keys = <T extends string>(labels: Record<T, string>) => Object.keys(labels) as T[];
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | "" => (allowed.includes(v as T) ? (v as T) : "");
const pickMany = <T extends string>(v: unknown, allowed: readonly T[]): T[] => (Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : []);

export function emptyMedicalStructured(): MedicalWishesStructured {
  return {
    version: 1,
    lifeSustainingGeneral: "",
    ventilation: "",
    artificialNutrition: "",
    resuscitation: "",
    painAndSedation: [],
    organDonation: "",
    organDonationPriority: "",
    placeOfDeath: "",
    endOfLifeReligious: [],
    chaplaincy: "",
    careGender: "",
    dignity: [],
    doctorContacts: [],
  };
}

/** Keeps only known keys with fitting values; anything else from an import or an old copy is dropped. */
export function normalizeMedicalStructured(raw: unknown): MedicalWishesStructured | undefined {
  if (!isObject(raw)) return undefined;
  const pain = applyExclusive(pickMany(raw.painAndSedation, keys(PAIN_SEDATION_LABELS)), ["talk"]);
  return {
    version: 1,
    lifeSustainingGeneral: pick(raw.lifeSustainingGeneral, keys(LIFE_SUSTAINING_LABELS)),
    ventilation: pick(raw.ventilation, keys(VENTILATION_LABELS)),
    artificialNutrition: pick(raw.artificialNutrition, keys(NUTRITION_LABELS)),
    // Fable K2-N1: the former option "no" had the same meaning as "unexpected_only" and is read as it.
    resuscitation: pick(raw.resuscitation === "no" ? "unexpected_only" : raw.resuscitation, keys(RESUSCITATION_LABELS)),
    painAndSedation: pain,
    organDonation: pick(raw.organDonation, keys(ORGAN_DONATION_LABELS)),
    organDonationPriority: pick(raw.organDonationPriority, keys(ORGAN_PRIORITY_LABELS)),
    placeOfDeath: pick(raw.placeOfDeath, keys(PLACE_OF_DEATH_LABELS)),
    endOfLifeReligious: pickMany(raw.endOfLifeReligious, keys(END_OF_LIFE_RELIGIOUS_LABELS)),
    chaplaincy: pick(raw.chaplaincy, keys(CHAPLAINCY_LABELS)),
    careGender: pick(raw.careGender, keys(CARE_GENDER_LABELS)),
    dignity: pickMany(raw.dignity, keys(DIGNITY_LABELS)),
    doctorContacts: normalizePersonRefs(raw.doctorContacts),
  };
}

/** Folder normalisation: every old field stays as it is; the structured part is cleaned if present. */
export function normalizeMedicalWishes(m: MedicalWishes): MedicalWishes {
  const wishes = normalizeMedicalStructured(m.wishes);
  const { wishes: _drop, ...rest } = m;
  void _drop;
  const imamSeelsorgeId = typeof m.imamSeelsorgeId === "string" && m.imamSeelsorgeId ? m.imamSeelsorgeId.slice(0, 100) : undefined;
  const { imamSeelsorgeId: _id, ...base } = rest;
  void _id;
  return { ...base, ...(imamSeelsorgeId ? { imamSeelsorgeId } : {}), ...(wishes ? { wishes } : {}) };
}

/** The structured wishes, or an empty form. Old free texts are not interpreted (they stay visible). */
export function medicalStructured(m: MedicalWishes | undefined): MedicalWishesStructured {
  return normalizeMedicalStructured(m?.wishes) ?? emptyMedicalStructured();
}

export interface MedicalLegacyEntry {
  key: "whoSpeaksToDoctors" | "documentLocation";
  label: string;
  value: string;
}

/** Labels of the old texts in forms and outputs. documentLocation never says "Patientenverfügung" (8-M2). */
export const MEDICAL_LEGACY_LABELS: Record<MedicalLegacyEntry["key"], string> = {
  whoSpeaksToDoctors: "Wer darf mit Ärzten sprechen?",
  documentLocation: "Ort von Dokumenten",
};

/** Old free texts of the first version that still hold something. */
export function legacyMedicalEntries(m: MedicalWishes | undefined): MedicalLegacyEntry[] {
  if (!m) return [];
  return (["whoSpeaksToDoctors", "documentLocation"] as const).flatMap((key) => {
    const value = text(m[key]).trim();
    return value ? [{ key, label: MEDICAL_LEGACY_LABELS[key], value }] : [];
  });
}

/** The Patientenverfügung entry of the document list (D-24), if any. */
export function directiveDocument(data: Pick<AmanahOrdnerData, "documents">) {
  return (data.documents ?? []).find((d) => d.type === "patientenverfuegung");
}

/**
 * Status shown on the page: the document list first; without it, the yes/no of the emergency card
 * (true → vorhanden, false → fehlt). "" when nothing is known.
 */
export function directiveStatus(data: Pick<AmanahOrdnerData, "documents" | "emergencyCard">): DocumentStatus | "" {
  const doc = directiveDocument(data);
  if (doc?.status) return doc.status;
  const has = data.emergencyCard?.hasPatientenverfuegung;
  return has === true ? "vorhanden" : has === false ? "fehlt" : "";
}

/** The emergency-card answer that matches a status, so both places never contradict each other. */
export function hasDirectiveFor(status: DocumentStatus | "", current: boolean | null): boolean | null {
  if (status === "vorhanden") return true;
  if (status === "fehlt") return false;
  return status === "" ? null : current;
}

/**
 * Fable K-M3: the yes/no of the emergency card follows the document list. Used wherever the card answer
 * is written (assistant), so both places never contradict each other. "pruefen" keeps a given answer.
 */
export function withDirectiveAnswer(data: Pick<AmanahOrdnerData, "documents" | "emergencyCard">, has: boolean | null): Pick<AmanahOrdnerData, "documents" | "emergencyCard"> {
  const current = directiveStatus(data);
  const status: DocumentStatus | "" = has === null ? "" : has ? (current === "pruefen" ? "pruefen" : "vorhanden") : "fehlt";
  const documents = has === null ? (data.documents ?? []) : upsertDocument(data.documents ?? [], "patientenverfuegung", { status: status || undefined });
  return { documents, emergencyCard: { ...data.emergencyCard, hasPatientenverfuegung: has } };
}

/** Status as text for every output, from the one source (document list, else the card). */
export function directiveStatusText(data: Pick<AmanahOrdnerData, "documents" | "emergencyCard">): string | null {
  const status = directiveStatus(data);
  return status ? DOCUMENT_STATUS_LABELS[status] : null;
}

/** Who acts in health matters according to the power-of-attorney wishes (read only here, D-09). */
export function healthRepresentative(data: Pick<AmanahOrdnerData, "powerOfAttorney" | "familyMembers">): string | null {
  const poa = data.powerOfAttorney;
  if (!poa) return null;
  const wishes = powerOfAttorneyWishes(poa);
  if (wishes.scope === "split") {
    const choice = wishes.areas.health;
    return holderName(data, choice) ? describeAreaChoice(data, choice) : null;
  }
  return poa.authorizedPerson.trim() || null;
}

const label = <T extends string>(labels: Record<T, string>, v: T | ""): string | null => (v ? labels[v] : null);
const list = <T extends string>(labels: Record<T, string>, values: readonly T[]): string | null => (values.length ? values.map((v) => labels[v]).join("; ") : null);
/** Fable R2: the stricter print check (also beginnings of secrets). */
const safe = (v: unknown): string | null => printSafe(text(v));

type MedicalRowSource = Pick<AmanahOrdnerData, "medicalWishes" | "familyMembers"> & Partial<Pick<AmanahOrdnerData, "documents" | "emergencyCard" | "powerOfAttorney">>;

/** Name of the imam/chaplain: the current contact name if linked, else the text. */
export function imamName(data: Pick<AmanahOrdnerData, "medicalWishes" | "familyMembers">): string | null {
  const m = data.medicalWishes;
  const member = m.imamSeelsorgeId ? (data.familyMembers ?? []).find((p) => p.id === m.imamSeelsorgeId) : undefined;
  const name = member ? [member.name, member.phone].filter(Boolean).join(", ") : text(m.imamSeelsorge);
  return safe(name);
}

export function doctorContactNames(refs: readonly PersonRef[], data: Pick<AmanahOrdnerData, "familyMembers">): string[] {
  return personRefNames(refs, data.familyMembers ?? []);
}

/**
 * Rows of the treatment wishes for every output (PDF, emergency package, readable export). Structured
 * choices first, then the person's own words, then old texts as "früher eingetragen". The place of the
 * Patientenverfügung comes only from the document list (8-M2).
 */
export function medicalWishesRows(data: MedicalRowSource): [string, string | null][] {
  const m = data.medicalWishes;
  const w = medicalStructured(m);
  const doctors = doctorContactNames(w.doctorContacts, data);
  const rows: [string, string | null][] = [
    [`Grundhaltung zu lebenserhaltenden Maßnahmen ${WISH_SUFFIX}`, label(LIFE_SUSTAINING_LABELS, w.lifeSustainingGeneral)],
    [`Künstliche Beatmung ${WISH_SUFFIX}`, label(VENTILATION_LABELS, w.ventilation)],
    [`Künstliche Ernährung und Flüssigkeit ${WISH_SUFFIX}`, label(NUTRITION_LABELS, w.artificialNutrition)],
    [`Wiederbelebung bei Herz-Kreislauf-Stillstand ${WISH_SUFFIX}`, label(RESUSCITATION_LABELS, w.resuscitation)],
    [`Schmerzbehandlung und Sedierung ${WISH_SUFFIX}`, list(PAIN_SEDATION_LABELS, w.painAndSedation)],
    ["Organspende (Wunsch, keine Erklärung zur Organspende)", label(ORGAN_DONATION_LABELS, w.organDonation)],
    ["Vorrang, wenn Organspende und Behandlungswünsche kollidieren", label(ORGAN_PRIORITY_LABELS, w.organDonationPriority)],
    ["Wo ich am liebsten sterben möchte", label(PLACE_OF_DEATH_LABELS, w.placeOfDeath)],
    [`Weitere Wünsche zur Behandlung ${WISH_SUFFIX}`, safe(m.medicalWishes)],
    ["Religiöse Begleitung", list(END_OF_LIFE_RELIGIOUS_LABELS, w.endOfLifeReligious)],
    ["Weitere religiöse Wünsche", safe(m.religiousWishes)],
    ["Imam / Seelsorge", imamName(data)],
    ["Besuch der Klinikseelsorge", label(CHAPLAINCY_LABELS, w.chaplaincy)],
    ["Pflege", label(CARE_GENDER_LABELS, w.careGender)],
    ["Würde und Privatsphäre", list(DIGNITY_LABELS, w.dignity)],
    ["Weitere Wünsche zu Würde und Privatsphäre", safe(m.dignityBoundaries)],
    ["Vertrauensperson für Gespräche mit Ärzten (keine Vollmacht)", doctors.length ? doctors.join(", ") : null],
  ];
  for (const legacy of legacyMedicalEntries(m)) rows.push([`${legacy.label} (früher eingetragen)`, safe(legacy.value)]);
  return rows;
}

/** Status and place of the Patientenverfügung from the document list; never the old general place. */
export function directiveRows(data: Pick<AmanahOrdnerData, "documents" | "emergencyCard">): [string, string | null][] {
  const status = directiveStatus(data);
  const location = text(directiveDocument(data)?.location).trim();
  return [
    ["Patientenverfügung", status ? DOCUMENT_STATUS_LABELS[status] : null],
    ["Wo liegt die Patientenverfügung", location ? safe(location) : null],
  ];
}

/** Open questions for doctor, lawyer and imam (only the person's own words). */
export function openQuestionRows(m: MedicalWishes): [string, string | null][] {
  return [
    ["Offene Fragen an Ärztin oder Arzt", safe(m.openQuestionsDoctor)],
    ["Offene Fragen an Anwalt oder Notar", safe(m.openQuestionsLawyer)],
    ["Offene Fragen an Imam", safe(m.openQuestionsImam)],
  ];
}

/** Treatment wishes: a choice (also "unsure") or the person's own words. */
export function hasTreatmentWishes(m: MedicalWishes | undefined): boolean {
  if (!m) return false;
  const w = medicalStructured(m);
  return Boolean(w.lifeSustainingGeneral || w.ventilation || w.artificialNutrition || w.resuscitation || w.painAndSedation.length || text(m.medicalWishes).trim());
}

/** Religious wishes for the last days: a choice or the person's own words. */
export function hasReligiousMedicalWishes(m: MedicalWishes | undefined): boolean {
  if (!m) return false;
  return Boolean(medicalStructured(m).endOfLifeReligious.length || text(m.religiousWishes).trim());
}

/** Something about treatment wishes is entered (new structure or old texts). */
export function hasMedicalWishes(data: MedicalRowSource): boolean {
  return medicalWishesRows(data).some(([, v]) => v !== null);
}

/** Short text for the religious wishes, e.g. for the care directive page (D-27). */
export function religiousSummary(m: MedicalWishes | undefined): string[] {
  if (!m) return [];
  const w = medicalStructured(m);
  return [
    ...w.endOfLifeReligious.map((v) => END_OF_LIFE_RELIGIOUS_LABELS[v]),
    ...(w.careGender ? [`Pflege: ${CARE_GENDER_LABELS[w.careGender]}`] : []),
    ...w.dignity.map((v) => DIGNITY_LABELS[v]),
  ];
}
