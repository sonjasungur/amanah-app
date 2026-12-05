export const GUIDED_FLOW_STORAGE_KEY = "amanah-guided-flow-state";

/**
 * Special target: the answer is added as a new entry to the digital legacy list (D-26) instead of
 * being written into a text field. Nothing existing is overwritten.
 */
export const DIGITAL_LEGACY_APPEND_PATH = "digitalLegacy";

/** Special target (D-14): the answer becomes an entry "to be sorted" in the central debts list, never a Barzakh text. */
export const DEBTS_APPEND_PATH = "debtsAmanah";

/**
 * Special target (Fable 8-M2, D-24): the place of the Patientenverfügung, written into the document list
 * (documents[patientenverfuegung].location), never into the old field medicalWishes.documentLocation.
 */
export const DIRECTIVE_LOCATION_PATH = "documents.patientenverfuegung.location";

/** Special target (AP22 EA-08, D-09): a trusted person for talks with doctors, added to the list. */
export const DOCTOR_CONTACTS_APPEND_PATH = "medicalWishes.wishes.doctorContacts";

export const ALLOWED_FIELD_PATHS = new Set([
  "userProfile.name",
  "emergencyCard.name",
  "emergencyCard.emergencyContact1.name",
  "emergencyCard.emergencyContact1.phone",
  "emergencyCard.emergencyContact1.relation",
  "emergencyCard.emergencyContact2.name",
  "emergencyCard.emergencyContact2.phone",
  "emergencyCard.emergencyContact2.relation",
  "emergencyCard.familyDoctor",
  "emergencyCard.allergies",
  "emergencyCard.medications",
  "emergencyCard.mosqueImam",
  "emergencyCard.preferredFuneralDirector",
  "emergencyCard.hasPatientenverfuegung",
  "emergencyCard.hasVorsorgevollmacht",
  "medicalWishes.medicalWishes",
  // Fable 8-M2: medicalWishes.documentLocation and .whoSpeaksToDoctors are old fields; no new writes.
  DIRECTIVE_LOCATION_PATH,
  DOCTOR_CONTACTS_APPEND_PATH,
  "medicalWishes.religiousWishes",
  "powerOfAttorney.authorizedPerson",
  "powerOfAttorney.substitutePerson",
  DIGITAL_LEGACY_APPEND_PATH,
  "powerOfAttorney.documents",
  "janazahWishes.preferredFuneralDirector",
  "janazahWishes.preferredMosque",
  "janazahWishes.messageToFamily",
  "janazahWishes.islamicBurialDesired",
  "janazahWishes.culturalExclusions",
  "janazahWishes.trustedContact",
  // Fable N10: burialPreference.familyNote is an old field (shown as "früher eingetragen"); no new writes.
  DEBTS_APPEND_PATH,
  "barzakhPlan.messageToFamily",
  "familyMessage.familyLetter",
  "familyMessage.keyWishesSummary",
  "familyMessage.whatsappMessage",
]);

export function isAllowedFieldPath(path: string): boolean {
  return ALLOWED_FIELD_PATHS.has(path);
}

export const FLOW_DISCLAIMER =
  "Der Assistent hilft beim Strukturieren. Er ersetzt keine rechtliche, medizinische oder religiöse Beratung.";
