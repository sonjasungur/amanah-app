/**
 * AP22 EA-01.3 / EA-09.1 (Strang C): the field ids of the 32 researched help texts, for the forms (Strang B).
 *
 * Client-safe on purpose: only ids, the form field they belong to and a short description (the label proposed by
 * the research). The help texts themselves stay on the server (registry.ts) and reach the browser only through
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
  /** Current label in the form, where the field exists. */
  labelBisher?: string;
  /** Short description: the label the research proposes (or the current one). */
  kurz: string;
  /** What the research recommends for the field itself (rewording, merging …), for Strang B. */
  empfehlung?: string;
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
    labelBisher: "Islamische Bestattung gewünscht?",
    kurz: "Ich bin Muslim/Muslima und wünsche eine Bestattung nach islamischen Regeln (Bestätigung)",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.noUnnecessaryDelay": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Keine unnötige Verzögerung?",
    kurz: "Wenn abgewogen werden muss: Was ist dir wichtiger?",
    empfehlung: "umformulieren",
    bereiche: ["islamisch", "rechtlich"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.ghusl": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Wünsche zur rituellen Waschung (Ghusl)",
    kurz: "Weitere Hinweise zur Waschung (optional)",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.preferredGhuslPersons": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Bevorzugte Personen oder Organisation für Ghusl",
    kurz: "Wer soll die Waschung übernehmen?",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.genderSpecificWishes": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Geschlechtsspezifische Wünsche",
    kurz: "Geschlechtsspezifische Wünsche",
    empfehlung: "streichen (in Info + Fragen aufteilen)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.whoMayBePresent": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    labelBisher: "Wer darf anwesend sein?",
    kurz: "Wer soll bei der Waschung dabei sein?",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.dignityBoundaries": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    labelBisher: "Würde / Schamgrenzen",
    kurz: "Zusätzliche Wünsche zur Würde (optional)",
    empfehlung: "info_statt_wunsch (+ kurzer Freitext)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "ghuslKafan.familyFarewell": {
    modul: "ghusl-kafan",
    pfad: "/dashboard/ghusl-kafan",
    status: "bestehend",
    labelBisher: "Familie darf Abschied nehmen?",
    kurz: "Darf meine Familie mich vor dem Schließen des Leichentuchs noch einmal sehen?",
    empfehlung: "behalten (Beschriftung präzisieren)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.kafan": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Wünsche zum Kafan (Leichentuch)",
    kurz: "Leichentuch",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.janazahPrayer": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Wünsche zum Janazah-Gebet",
    kurz: "Wünsche zum Totengebet",
    empfehlung: "umformulieren",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.preferredMosque": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Moschee oder Gemeinde (Totengebet und Ansprechpartner)",
    kurz: "Moschee oder Gemeinde (Totengebet und Ansprechpartner)",
    empfehlung: "behalten",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "janazah.peopleToNotify": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "bestehend",
    labelBisher: "Personen, die informiert werden sollen",
    kurz: "Personen, die informiert werden sollen",
    empfehlung: "behalten (aus Kontakten wählen, EA-12.1)",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.rechtsschule": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Nach welcher Rechtsschule sollen Waschung, Leichentuch und Gebet möglichst ausgeführt werden?",
    empfehlung: "neu",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.frauenTeilnahme": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Teilnahme der Frauen meiner Familie und Freundinnen",
    empfehlung: "neu",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "neu.duaWunsch": {
    modul: "janazah",
    pfad: "/dashboard/janazah",
    status: "neu",
    kurz: "Meine Bitte um Duʿāʾ (an Familie und Gemeinde)",
    empfehlung: "neu",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-janazah.json",
  },
  "medicalWishes.medicalWishes": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Medizinische Wünsche",
    kurz: "Was ist dir bei einer Behandlung sonst noch wichtig?",
    empfehlung: "Freitext behalten, aber nach den Auswahlfeldern lifeSustainingGeneral, ventilation, artificialNutrition, resuscitation, painAndSedation anzeigen.",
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
    labelBisher: "Religiöse Wünsche",
    kurz: "Religiöse Wünsche für die letzten Tage und Stunden",
    empfehlung: "Mehrfachauswahl endOfLifeReligious davor; Freitext für Ergänzungen behalten.",
    bereiche: ["islamisch", "rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.imamSeelsorge": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Imam / Seelsorge",
    kurz: "Imam oder Seelsorgerin, die gerufen werden soll",
    empfehlung: "Teilfelder Name, Moschee/Gemeinde, Telefon; Auswahl „Klinikseelsorge darf mich besuchen: ja / nur muslimisch / nein“.",
    bereiche: ["islamisch"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.dignityBoundaries": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Schamgrenzen / Pflege",
    kurz: "Würde und Privatsphäre bei Pflege und Untersuchung",
    bereiche: ["islamisch", "medizinisch"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.whoSpeaksToDoctors": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Wer darf mit Ärzten sprechen?",
    kurz: "Vertrauensperson für Gespräche mit Ärzten",
    empfehlung: "Zusatzfrage „Hat diese Person eine schriftliche Vorsorgevollmacht für Gesundheit? ja / nein / weiß nicht“ mit Verweis auf das Modul Vollmacht.",
    bereiche: ["rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.documentLocation": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Wo liegt die offizielle Patientenverfügung?",
    kurz: "Wo liegt deine Patientenverfügung?",
    bereiche: ["rechtlich"],
    quelle: "hilfetexte-krankheit.json",
  },
  "emergencyCard.hasPatientenverfuegung": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Patientenverfügung vorhanden?",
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
    labelBisher: "Offene Fragen an Arzt",
    kurz: "Offene Fragen an Arzt",
    empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext.",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.openQuestionsLawyer": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Offene Fragen an Anwalt",
    kurz: "Offene Fragen an Anwalt",
    empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext.",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
  "medicalWishes.openQuestionsImam": {
    modul: "krankheit",
    pfad: "/dashboard/krankheit",
    status: "bestehend",
    labelBisher: "Offene Fragen an Imam",
    kurz: "Offene Fragen an Imam",
    empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext.",
    bereiche: [],
    quelle: "hilfetexte-krankheit.json",
  },
};

export function isHelpFieldId(id: string): id is HelpFieldId {
  return Object.prototype.hasOwnProperty.call(HELP_FIELD_INFO, id);
}
