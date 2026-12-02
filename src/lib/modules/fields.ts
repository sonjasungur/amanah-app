import type { FieldConfig } from "@/components/modules/module-form";

export const emergencyCardFields: FieldConfig[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "birthDate", label: "Geburtsdatum", type: "date", helpText: "Format TT.MM.JJJJ" },
  { key: "emergencyContact1.name", label: "Notfallkontakt 1 — Name", type: "text" },
  { key: "emergencyContact1.phone", label: "Notfallkontakt 1 — Telefon", type: "text" },
  { key: "emergencyContact1.relation", label: "Notfallkontakt 1 — Beziehung", type: "text" },
  { key: "emergencyContact2.name", label: "Notfallkontakt 2 — Name", type: "text" },
  { key: "emergencyContact2.phone", label: "Notfallkontakt 2 — Telefon", type: "text" },
  { key: "familyDoctor", label: "Hausarzt", type: "text" },
  { key: "illnesses", label: "Krankheiten", type: "textarea" },
  { key: "medications", label: "Medikamente", type: "textarea" },
  { key: "allergies", label: "Allergien", type: "textarea" },
  { key: "language", label: "Sprache", type: "text" },
  { key: "mosqueImam", help: "moschee-bestatter", label: "Moschee / Imam", type: "text" },
  { key: "preferredFuneralDirector", help: "moschee-bestatter", label: "Gewünschter Bestatter", type: "text" },
  // Fable K-M3: whether there is a Patientenverfügung is entered once, on "Wünsche bei Krankheit" (document list);
  // the emergency card shows it (notfallkarte/page.tsx).
  { key: "hasVorsorgevollmacht", help: "vorsorgevollmacht", label: "Vorsorgevollmacht vorhanden?", type: "boolean" },
  { key: "hasJanazahWishes", label: "Janazah-Wünsche vorhanden?", type: "boolean" },
];

/**
 * AP22 EA-08: the page "Krankheit" uses the structured editor (components/vorsorge/medical-wishes-editor.tsx).
 * These are its remaining own-words fields, also used by the guided Vorsorge. whoSpeaksToDoctors and
 * documentLocation are old texts ("Früher eingetragen"): people and the place of the Patientenverfügung
 * have their central places (D-09, D-24, Fable 8-M2).
 */
export const medicalFields: FieldConfig[] = [
  { key: "medicalWishes", label: "Was ist dir bei einer Behandlung sonst noch wichtig? (optional)", type: "textarea", helpText: "Das ist keine Patientenverfügung." },
  { key: "religiousWishes", label: "Weitere religiöse Wünsche (optional)", type: "textarea" },
  { key: "imamSeelsorge", label: "Imam oder Seelsorgerin, die gerufen werden soll", type: "text" },
  { key: "dignityBoundaries", help: "schamgrenzen", label: "Weitere Wünsche zu Würde und Privatsphäre (optional)", type: "textarea" },
  { key: "openQuestionsDoctor", label: "Offene Fragen an deine Ärztin oder deinen Arzt", type: "textarea" },
  { key: "openQuestionsLawyer", label: "Offene Fragen an Anwalt oder Notar", type: "textarea" },
  { key: "openQuestionsImam", label: "Offene Fragen an einen Imam", type: "textarea" },
];

/**
 * Only the two person fields stay plain inputs (also used by the guided Vorsorge). The area texts of
 * the first version are replaced by structured wishes (AP22 EA-07, components/vorsorge/poa-wishes-editor.tsx).
 */
export const powerOfAttorneyFields: FieldConfig[] = [
  { key: "authorizedPerson", help: "vorsorgevollmacht", label: "Bevollmächtigte Person", type: "text" },
  { key: "substitutePerson", label: "Ersatzperson", type: "text" },
];

/**
 * Fable 1-M1: the people are chosen on the page (PersonPicker, ContactChoice), the housing wish is a
 * choice (components/vorsorge/care-directive-editor.tsx); these are the remaining notes.
 */
export const careDirectiveFields: FieldConfig[] = [
  { key: "preferredGuardian", help: "betreuungsverfuegung", label: "Gewünschter Betreuer (Name)", type: "text" },
  { key: "careHousingWishes", label: "Weitere Wünsche zu Pflege und Wohnen (optional)", type: "textarea" },
  { key: "religiousWishes", label: "Weitere religiöse Wünsche für die Betreuung (optional)", type: "textarea" },
  { key: "languageFamilyNotes", label: "Hinweise zu Sprache und Familie (optional)", type: "textarea" },
];

export { janazahFields } from "@/lib/modules/janazah-sections";

/**
 * Plain fields of "Ghusl & Kafan" that remain after AP22 EA-11.2. The page and the Janazah assistant use
 * the structured editor (components/vorsorge/ghusl-kafan-editor.tsx); the free texts whoMayBePresent,
 * preferredGhuslTeam and spouseNote are shown there as "Früher eingetragen".
 */
export const ghuslKafanFields: FieldConfig[] = [
  { key: "dignityBoundaries", fieldHelp: "ghusl-wuerde", label: "Zusätzliche Wünsche zur Würde (optional)", type: "textarea" },
  { key: "familyFarewell", label: "Darf meine Familie mich vor dem Schließen des Leichentuchs noch einmal sehen?", type: "select", options: [
    { value: "yes", label: "Ja" }, { value: "no", label: "Nein" }, { value: "conditional", label: "Unter Bedingungen" },
  ]},
  { key: "familyFarewellConditions", label: "Bedingungen", type: "textarea" },
  { key: "notes", label: "Zusätzliche Hinweise", type: "textarea" },
];

export const burialFields: FieldConfig[] = [
  { key: "burialGermanyPreferred", label: "Beisetzung Deutschland bevorzugt?", type: "boolean" },
  { key: "repatriationPreferred", label: "Überführung bevorzugt?", type: "boolean" },
  { key: "decisionCriteria", label: "Entscheidungskriterien", type: "textarea" },
  { key: "cityPlz", label: "Stadt / PLZ", type: "text" },
  { key: "contactPerson", label: "Ansprechpartner", type: "text" },
  { key: "costDocumentNotes", label: "Kosten- / Dokumente-Hinweise", type: "textarea" },
  { key: "familyNote", label: "Familienhinweis", type: "textarea" },
];

export const inheritanceFields: FieldConfig[] = [
  { key: "married", help: "erbprofil", label: "Verheiratet?", type: "boolean" },
  { key: "spouseAlive", label: "Ehepartner lebt?", type: "boolean" },
  { key: "sons", label: "Anzahl Söhne", type: "number" },
  { key: "daughters", label: "Anzahl Töchter", type: "number" },
  { key: "parentsAlive", label: "Eltern leben?", type: "boolean" },
  { key: "siblings", label: "Geschwister?", type: "boolean" },
  { key: "stepchildren", label: "Stiefkinder?", type: "boolean" },
  { key: "fosterChildren", label: "Pflegekinder?", type: "boolean" },
  { key: "nonMuslimRelatives", label: "Nicht-muslimische Angehörige?", type: "boolean" },
  { key: "realEstate", label: "Immobilien?", type: "boolean" },
  { key: "companyGmbH", label: "Firma / GmbH?", type: "boolean" },
  { key: "foreignProperty", label: "Auslandseigentum?", type: "boolean" },
  { key: "approximateWealth", label: "Vermögen grob", type: "text" },
  // AP22 D-14: debts are read from "Schulden & Amanah"; the old text is shown as "Früher eingetragen".
  {
    key: "desiredWasiyyah", help: "wasiyya",
    label: "Deine Notizen zur Waṣiyya (unverbindlich)",
    type: "textarea",
    helpText: "Nur eine Notiz für das Gespräch. Sie ist kein Testament und regelt nichts. Ob und wie sich ein Wunsch umsetzen lässt, klären Gelehrte und Anwalt oder Notar.",
  },
  // AP22 D-16: Sadaqa Jariya is entered on its own page; the old note is shown as "Früher eingetragen".
  { key: "openQuestionsImam", label: "Offene Fragen an Imam", type: "textarea" },
  { key: "openQuestionsLawyer", label: "Offene Fragen an Anwalt/Notar", type: "textarea" },
];

export const barzakhFields: FieldConfig[] = [
  // Fable 1-M1: the list "Was zuerst prüfen" is chosen above (barzakh/page.tsx); this is the note to it.
  { key: "familyFirstCheck", label: "Weitere Hinweise, was deine Familie zuerst prüfen soll (optional)", type: "textarea" },
  // AP22 D-14/D-16: debts and Sadaqa Jariya are read from their central pages (barzakh/page.tsx).
  { key: "desiredDuas", label: "Gewünschte Duas", type: "textarea" },
  // D-19: cultural exclusions are entered once in the Janazah wishes; the old Barzakh text is "früher eingetragen".
  // Fable N9 / D-08: people to contact are read from the Janazah wishes (barzakh/page.tsx).
  { key: "messageToFamily", label: "Nachricht an Familie", type: "textarea", helpText: "Deinen ausführlichen Brief schreibst du im Familienbrief." },
];

export const sadaqaFields: FieldConfig[] = [
  { key: "joinFoerderkreis", label: "Förderkreis beitreten?", type: "boolean" },
  { key: "preferredPot", help: "sadaqa-jariya", label: "Bevorzugter Topf", type: "select", options: [
    { value: "allgemein", label: "Sadaqa Jariya allgemein" },
    { value: "wasser", label: "Wasser & Infrastruktur" },
    { value: "bildung", label: "Bildung & Wissen" },
    { value: "medizin", label: "Medizinische Sadaqa Jariya" },
    { value: "gemeinde", label: "Gemeindeprojekte" },
    { value: "waisen", label: "Waisen / Familienhilfe" },
  ]},
  { key: "monthlyAmount", label: "Monatlicher Wunschbetrag", type: "text" },
  { key: "oneTimeAmount", label: "Einmaliger Wunschbetrag", type: "text" },
  // Fable N9 / D-07: chosen from "Familie & Kontakte" on the page (sadaqa-jariya/page.tsx).
  { key: "gemeinsam1Link", label: "Link zu einem Spendenprojekt (optional)", type: "text" },
];

export const familyFields: FieldConfig[] = [
  { key: "familyLetter", label: "Familienbrief", type: "textarea" },
  { key: "whatsappMessage", label: "WhatsApp-Nachricht", type: "textarea" },
  { key: "conversationGuide", label: "Gesprächsleitfaden", type: "textarea" },
  { key: "keyWishesSummary", label: "Meine wichtigsten Wünsche — Zusammenfassung", type: "textarea" },
];
