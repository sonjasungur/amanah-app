/**
 * AP22 EA-01.3 / EA-09.1 (Strang C): the field ids of the 32 researched help texts, for the forms (Strang B).
 *
 * Client-safe on purpose: only ids, the form field they belong to and a short description (the label proposed by
 * the research). The editorial notes (former label, recommendation of the research) are server-only in
 * field-ids-redaktion.ts (Fable RC-L5). The help texts themselves stay on the server (registry.ts) and reach the browser only through
 * /api/help/[id]. Generated from src/lib/help/content/hilfetexte-*.json; a test keeps both in step.
 *
 * Usage in a field config: `{ key: "ghusl", fieldHelp: "janazah.ghusl", ... }`. The id is the form path
 * `<section>.<field>`; ids starting with "neu." belong to fields the research proposes and that do not exist yet.
 */

/** Which kind of statements a help text contains; medical and legal parts are marked as such in the help box. */
export type HelpArea = "islamisch" | "medizinisch" | "rechtlich";

export interface HelpFieldInfo {
  /** Dashboard module the field belongs to. */
  modul: "janazah" | "ghusl-kafan" | "krankheit";
  pfad: string;
  /** "bestehend": the field exists; "neu"/"vorschlag": the research proposes it. */
  status: "bestehend" | "neu" | "vorschlag";
  /** Short description: the label the research proposes (or the current one). */
  kurz: string;
  bereiche: readonly HelpArea[];
  /** Research file the text comes from. */
  quelle: "hilfetexte-janazah.json" | "hilfetexte-krankheit.json";
}

export const HELP_FIELD_IDS = [
  "janazah.islamicBurialDesired",
  "janazah.noUnnecessaryDelay",
  "janazah.ghusl",
  "janazah.preferredGhuslPersons",
  "janazah.genderSpecificWishes",
  "ghuslKafan.whoMayBePresent",
  "ghuslKafan.dignityBoundaries",
  "ghuslKafan.familyFarewell",
  "janazah.kafan",
  "janazah.janazahPrayer",
  "janazah.preferredMosque",
  "janazah.peopleToNotify",
  "neu.rechtsschule",
  "neu.frauenTeilnahme",
  "neu.duaWunsch",
  "medicalWishes.medicalWishes",
  "medicalWishes.lifeSustainingGeneral",
  "medicalWishes.ventilation",
  "medicalWishes.artificialNutrition",
  "medicalWishes.resuscitation",
  "medicalWishes.painAndSedation",
  "medicalWishes.organDonation",
  "medicalWishes.religiousWishes",
  "medicalWishes.imamSeelsorge",
  "medicalWishes.dignityBoundaries",
  "medicalWishes.whoSpeaksToDoctors",
  "medicalWishes.documentLocation",
  "emergencyCard.hasPatientenverfuegung",
  "medicalWishes.placeOfDeath",
  "medicalWishes.openQuestionsDoctor",
  "medicalWishes.openQuestionsLawyer",
  "medicalWishes.openQuestionsImam",
] as const;

export type HelpFieldId = (typeof HELP_FIELD_IDS)[number];

export const HELP_FIELD_INFO: Record<HelpFieldId, HelpFieldInfo> = {
  "janazah.islamicBurialDesired": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Ich bin Muslim/Muslima und wünsche eine Bestattung nach islamischen Regeln (Bestätigung)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.noUnnecessaryDelay": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Wenn abgewogen werden muss: Was ist dir wichtiger?",
    bereiche: ["islamisch", "rechtlich"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.ghusl": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Weitere Hinweise zur Waschung (optional)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.preferredGhuslPersons": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Wer soll die Waschung übernehmen?",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.genderSpecificWishes": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Geschlechtsspezifische Wünsche",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.whoMayBePresent": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    kurz: "Wer soll bei der Waschung dabei sein?",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.dignityBoundaries": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    kurz: "Zusätzliche Wünsche zur Würde (optional)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.familyFarewell": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    kurz: "Darf meine Familie mich vor dem Schließen des Leichentuchs noch einmal sehen?",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.kafan": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Leichentuch",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.janazahPrayer": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Wünsche zum Totengebet",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.preferredMosque": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Moschee oder Gemeinde (Totengebet und Ansprechpartner)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.peopleToNotify": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    kurz: "Personen, die informiert werden sollen",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.rechtsschule": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Nach welcher Rechtsschule sollen Waschung, Leichentuch und Gebet möglichst ausgeführt werden?",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.frauenTeilnahme": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Teilnahme der Frauen meiner Familie und Freundinnen",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.duaWunsch": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Meine Bitte um Duʿāʾ (an Familie und Gemeinde)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "medicalWishes.medicalWishes": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Was ist dir bei einer Behandlung sonst noch wichtig?",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.lifeSustainingGeneral": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Wenn Ärzte keine Aussicht auf Besserung mehr sehen: Was ist deine Grundhaltung?",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.ventilation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Künstliche Beatmung",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.artificialNutrition": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Künstliche Ernährung und Flüssigkeit (Sonde, PEG, Infusion)",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.resuscitation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Wiederbelebung bei Herz-Kreislauf-Stillstand",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.painAndSedation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Schmerzbehandlung und Sedierung",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.organDonation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Organspende und Hirntod",
    bereiche: ["islamisch", "medizinisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.religiousWishes": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Religiöse Wünsche für die letzten Tage und Stunden",
    bereiche: ["islamisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.imamSeelsorge": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Imam oder Seelsorgerin, die gerufen werden soll",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.dignityBoundaries": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Würde und Privatsphäre bei Pflege und Untersuchung",
    bereiche: ["islamisch", "medizinisch"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.whoSpeaksToDoctors": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Vertrauensperson für Gespräche mit Ärzten",
    bereiche: ["rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.documentLocation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Wo liegt deine Patientenverfügung?",
    bereiche: ["rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "emergencyCard.hasPatientenverfuegung": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Hast du eine Patientenverfügung?",
    bereiche: ["islamisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.placeOfDeath": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "vorschlag",
    kurz: "Wo möchtest du am liebsten sterben, wenn es sich abzeichnet?",
    bereiche: ["medizinisch"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.openQuestionsDoctor": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Offene Fragen an Arzt",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.openQuestionsLawyer": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Offene Fragen an Anwalt",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.openQuestionsImam": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    kurz: "Offene Fragen an Imam",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
};

export function isHelpFieldId(id: string): id is HelpFieldId {
  return Object.prototype.hasOwnProperty.call(HELP_FIELD_INFO, id);
}
