import "server-only";
import type { HelpFieldId } from "./field-ids";

/**
 * Editorial notes of the research on the help fields (Fable RC-L5): the current label and what the research recommends
 * for the field. Internal, for /wissen/redaktion/hilfetexte only; not part of the client bundle (moved from field-ids.ts).
 */
export interface HelpFieldRedaktion {
  /** Current label in the form, where the field exists. */
  labelBisher?: string;
  /** What the research recommends for the field itself (rewording, merging …), for Strang B. */
  empfehlung?: string;
}

export const HELP_FIELD_REDAKTION: Partial<Record<HelpFieldId, HelpFieldRedaktion>> = {
  "janazah.islamicBurialDesired": { labelBisher: "Islamische Bestattung gewünscht?", empfehlung: "umformulieren" },
  "janazah.noUnnecessaryDelay": { labelBisher: "Keine unnötige Verzögerung?", empfehlung: "umformulieren" },
  "janazah.ghusl": { labelBisher: "Wünsche zur rituellen Waschung (Ghusl)", empfehlung: "umformulieren" },
  "janazah.preferredGhuslPersons": { labelBisher: "Bevorzugte Personen oder Organisation für Ghusl", empfehlung: "umformulieren" },
  "janazah.genderSpecificWishes": { labelBisher: "Geschlechtsspezifische Wünsche", empfehlung: "streichen (in Info + Fragen aufteilen)" },
  "ghuslKafan.whoMayBePresent": { labelBisher: "Wer darf anwesend sein?", empfehlung: "umformulieren" },
  "ghuslKafan.dignityBoundaries": { labelBisher: "Würde / Schamgrenzen", empfehlung: "info_statt_wunsch (+ kurzer Freitext)" },
  "ghuslKafan.familyFarewell": { labelBisher: "Familie darf Abschied nehmen?", empfehlung: "behalten (Beschriftung präzisieren)" },
  "janazah.kafan": { labelBisher: "Wünsche zum Kafan (Leichentuch)", empfehlung: "umformulieren" },
  "janazah.janazahPrayer": { labelBisher: "Wünsche zum Janazah-Gebet", empfehlung: "umformulieren" },
  "janazah.preferredMosque": { labelBisher: "Moschee oder Gemeinde (Totengebet und Ansprechpartner)", empfehlung: "behalten" },
  "janazah.peopleToNotify": { labelBisher: "Personen, die informiert werden sollen", empfehlung: "behalten (aus Kontakten wählen, EA-12.1)" },
  "neu.rechtsschule": { empfehlung: "neu" },
  "neu.frauenTeilnahme": { empfehlung: "neu" },
  "neu.duaWunsch": { empfehlung: "neu" },
  "medicalWishes.medicalWishes": { labelBisher: "Medizinische Wünsche", empfehlung: "Freitext behalten, aber nach den Auswahlfeldern lifeSustainingGeneral, ventilation, artificialNutrition, resuscitation, painAndSedation anzeigen." },
  "medicalWishes.religiousWishes": { labelBisher: "Religiöse Wünsche", empfehlung: "Mehrfachauswahl endOfLifeReligious davor; Freitext für Ergänzungen behalten." },
  "medicalWishes.imamSeelsorge": { labelBisher: "Imam / Seelsorge", empfehlung: "Teilfelder Name, Moschee/Gemeinde, Telefon; Auswahl „Klinikseelsorge darf mich besuchen: ja / nur muslimisch / nein“." },
  "medicalWishes.dignityBoundaries": { labelBisher: "Schamgrenzen / Pflege" },
  "medicalWishes.whoSpeaksToDoctors": { labelBisher: "Wer darf mit Ärzten sprechen?", empfehlung: "Zusatzfrage „Hat diese Person eine schriftliche Vorsorgevollmacht für Gesundheit? ja / nein / weiß nicht“ mit Verweis auf das Modul Vollmacht." },
  "medicalWishes.documentLocation": { labelBisher: "Wo liegt die offizielle Patientenverfügung?" },
  "emergencyCard.hasPatientenverfuegung": { labelBisher: "Patientenverfügung vorhanden?" },
  "medicalWishes.openQuestionsDoctor": { labelBisher: "Offene Fragen an Arzt", empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext." },
  "medicalWishes.openQuestionsLawyer": { labelBisher: "Offene Fragen an Anwalt", empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext." },
  "medicalWishes.openQuestionsImam": { labelBisher: "Offene Fragen an Imam", empfehlung: "Antippbare Vorschlagsfragen (Chips) zusätzlich zum Freitext." },
};
