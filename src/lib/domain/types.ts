export type ReviewStatus = "draft" | "needs_scholar_review" | "reviewed";

export interface UserProfile {
  name: string;
  birthDate: string;
  language: string;
}

export type FamilyRelationType = "ehepartner" | "kind" | "elternteil" | "geschwister" | "sonstige";
export type FamilyRole = "notfallkontakt" | "vertrauensperson" | "vormund_wunsch";

export interface FamilyMember {
  id: string;
  name: string;
  relation: string;
  /** Structured relation, reused by the testament questionnaire. */
  relationType?: FamilyRelationType;
  roles?: FamilyRole[];
  birthDate?: string;
  phone?: string;
  notes?: string;
}

export interface EmergencyContact {
  name: string;
  phone: string;
  relation: string;
}

export interface EmergencyCard {
  name: string;
  birthDate: string;
  emergencyContact1: EmergencyContact;
  emergencyContact2: EmergencyContact;
  familyDoctor: string;
  illnesses: string;
  medications: string;
  allergies: string;
  language: string;
  mosqueImam: string;
  preferredFuneralDirector: string;
  hasPatientenverfuegung: boolean | null;
  hasVorsorgevollmacht: boolean | null;
  hasJanazahWishes: boolean | null;
}

/** AP22 EA-08 (Recherche KRANKHEIT-PATIENTENVERFUEGUNG.md §6, U1–U10): choices, never a pre-selected option. */
export type LifeSustainingChoice = "all_sensible" | "no_prolonging" | "talk_first" | "unsure" | "no_answer";
export type VentilationChoice = "yes" | "bridge_only" | "no" | "talk" | "no_answer";
export type NutritionChoice = "yes" | "relief_only" | "no_with_care" | "talk" | "no_answer";
export type ResuscitationChoice = "yes" | "unexpected_only" | "no" | "talk" | "no_answer";
export type PainSedationChoice = "strong_relief" | "stay_awake" | "sedation_if_needed" | "time_before_sedation" | "accept_shortening" | "no_shortening" | "talk";
export type OrganDonationChoice = "yes" | "no" | "family_with_imam" | "undecided";
export type OrganDonationPriority = "donation" | "directive" | "unknown";
export type PlaceOfDeathChoice = "home" | "hospital" | "hospice" | "no_preference" | "talk";
export type EndOfLifeReligiousChoice = "talqin" | "qibla" | "recitation" | "call_imam" | "prayer_support" | "muslim_relatives_only" | "all_relatives_welcome" | "halal_food";
export type ChaplaincyChoice = "yes" | "muslim_only" | "no";
export type CareGenderChoice = "women" | "men" | "any";
export type DignityChoice = "same_gender_doctors" | "cover_body" | "relative_present";

/**
 * AP22 EA-08: structured wishes for serious illness. Wishes only, no Patientenverfügung (§ 1827 BGB).
 * Missing in folders from before; read through medicalStructured() (lib/vorsorge/medical-wishes.ts).
 * Where the Patientenverfügung is kept lives in documents[] (D-24); who acts in health matters lives
 * in the power-of-attorney wishes (D-09).
 */
export interface MedicalWishesStructured {
  version: 1;
  lifeSustainingGeneral: LifeSustainingChoice | "";
  ventilation: VentilationChoice | "";
  artificialNutrition: NutritionChoice | "";
  resuscitation: ResuscitationChoice | "";
  painAndSedation: PainSedationChoice[];
  organDonation: OrganDonationChoice | "";
  organDonationPriority: OrganDonationPriority | "";
  placeOfDeath: PlaceOfDeathChoice | "";
  endOfLifeReligious: EndOfLifeReligiousChoice[];
  chaplaincy: ChaplaincyChoice | "";
  careGender: CareGenderChoice | "";
  dignity: DignityChoice[];
  /** Trusted people for talks with doctors (D-09), from "Familie & Kontakte" or typed. No power of attorney. */
  doctorContacts: PersonRef[];
}

export interface MedicalWishes {
  /** AP22 EA-08 structured wishes. */
  wishes?: MedicalWishesStructured;
  /** Now "Was ist dir bei einer Behandlung sonst noch wichtig?" after the choices (same field, U1). */
  medicalWishes: string;
  /** Now "Weitere religiöse Wünsche" after the choices (same field, U2). */
  religiousWishes: string;
  /** Imam or chaplain: the name as text, with imamSeelsorgeId when chosen from "Familie & Kontakte" (U3). */
  imamSeelsorge: string;
  imamSeelsorgeId?: string;
  /** Now "Weitere Wünsche zu Würde und Privatsphäre" after the choices (same field, U4). */
  dignityBoundaries: string;
  /**
   * @deprecated AP22 EA-08 (U5, D-09): free text of the first version; the people are in wishes.doctorContacts.
   * Kept and shown as "Früher eingetragen", never overwritten.
   */
  whoSpeaksToDoctors: string;
  /**
   * @deprecated AP22 EA-08 (U6, D-24, Fable 8-M2): the place of the Patientenverfügung lives in
   * documents[patientenverfuegung]. The assistant once wrote a general "place of important documents"
   * here, so old values are shown and printed as "Ort von Dokumenten (früher eingetragen)", never as the
   * place of the Patientenverfügung.
   */
  documentLocation: string;
  openQuestionsDoctor: string;
  openQuestionsLawyer: string;
  openQuestionsImam: string;
}

/** Areas a power of attorney can cover (AP22 EA-07.1). Burial is not one of them: it belongs to Janazah. */
export type PoaAreaId = "health" | "authorities" | "finance" | "housing" | "care" | "mail";

/** Who should act in one area: the preferred person, the substitute, another contact, nobody, or not decided. */
export type PoaHolder = "authorized" | "substitute" | "other" | "none" | "undecided";

export interface PoaAreaChoice {
  holder: PoaHolder;
  /** Only for "other": a person from "Familie & Kontakte", with the name kept as fallback text. */
  personId?: string;
  personName?: string;
}

/**
 * The person's wishes for a power of attorney, structured (AP22 EA-07). These are wishes for the
 * conversation with a notary or lawyer, never an effective power of attorney.
 */
export interface PowerOfAttorneyWishes {
  version: 1;
  /** "all": the preferred person for all matters (default); "split": a choice per area. */
  scope: "all" | "split";
  areas: Record<PoaAreaId, PoaAreaChoice>;
  /** Also for online accounts and digital data. Details live in the digital legacy. */
  onlineAccounts: "ja" | "nein" | "offen" | "";
  /** Should it also apply after death? Only noted; a lawyer or notary clarifies the form. */
  beyondDeath: "ja" | "nein" | "offen" | "";
  /** The only free text: additional notes. */
  additionalNotes: string;
  /** "Wer soll NICHT entscheiden?": people from "Familie & Kontakte" (or typed). Missing in wishes saved before. */
  excludedPeople?: PersonRef[];
}

export interface PowerOfAttorney {
  authorizedPerson: string;
  substitutePerson: string;
  /** @deprecated AP22 EA-07: free text of the first version. Kept and shown as "Früher eingetragen", never overwritten. */
  medical: string;
  /** @deprecated see medical */
  authorities: string;
  /** @deprecated see medical */
  bank: string;
  /** @deprecated see medical */
  housing: string;
  /** @deprecated see medical */
  care: string;
  /** @deprecated see medical. Burial and the care of the dead belong to the Janazah area. */
  burial: string;
  /** @deprecated see medical. Places of documents belong to "Wichtige Dokumente". */
  documents: string;
  /** @deprecated see medical. Digital accounts belong to the digital legacy (D-26). */
  digitalAccounts: string;
  /** @deprecated see medical */
  excludedPersons: string;
  /** Structured wishes (AP22 EA-07). Missing in folders from before; read through powerOfAttorneyWishes(). */
  wishes?: PowerOfAttorneyWishes;
}

export type CareHousingChoice = "home" | "with_family" | "facility_muslim" | "facility_ok" | "undecided";

export interface CareDirective {
  preferredGuardian: string;
  /** Name as text; excludedGuardianId when chosen from "Familie & Kontakte" (D-10, D-31). */
  excludedGuardian: string;
  excludedGuardianId?: string;
  /** Now "Weitere religiöse Wünsche für die Betreuung"; the wishes from "Krankheit" are shown above (D-27). */
  religiousWishes: string;
  /** AP22 EA-01.2: where the person would like to live when care is needed. */
  careHousing?: CareHousingChoice | "";
  /** Now "Weitere Wünsche zu Pflege und Wohnen" after the choice (same field). */
  careHousingWishes: string;
  languageFamilyNotes: string;
}

/** A person from "Familie & Kontakte" (id) with the name kept as fallback text, so removing a contact loses nothing. */
export interface PersonRef {
  id?: string;
  name: string;
}

/** Recherche JGK §5.4: what matters more when a choice must be made. Fast burial stays the rule (JGK-C05). */
export type JanazahDelayPriority = "fast" | "short_wait" | "family_imam";
export type JanazahPrayerWish = "inform_community" | "ask_dua" | "leader" | "absentee_abroad" | "none";
export type JanazahNotifyWay = "personal" | "via_mosque" | "inner_circle";
export type JanazahNotifyGroup = "family" | "mosque_community" | "friends" | "colleagues" | "neighbours";
/** EA-14: never a general ban; the person's own attitude, within the rules of community and cemetery. */
export type WomenParticipation = "welcome_prayer_and_grave" | "welcome_prayer_self_decide" | "family_decides";
export type MadhhabChoice = "hanafi" | "maliki" | "shafii" | "hanbali" | "community" | "unknown";

/**
 * AP22 EA-11/12/14: structured Janazah wishes. Fixed rules are shown as information and never asked.
 * Missing in folders from before; read through janazahStructured() (lib/vorsorge/janazah-wishes.ts).
 */
export interface JanazahStructuredWishes {
  version: 1;
  delayPriority: JanazahDelayPriority | "";
  school: MadhhabChoice | "";
  prayerWishes: JanazahPrayerWish[];
  /** Only with "leader": who should lead the prayer, if possible. */
  prayerLeader: string;
  notifyPeople: PersonRef[];
  notifyGroups: JanazahNotifyGroup[];
  notifyWays: JanazahNotifyWay[];
  includePeople: PersonRef[];
  womenParticipation: WomenParticipation | "";
  /**
   * Fable M3 (privacy default): the Janazah document often goes to mosque and funeral director. Debts,
   * Amanah and donation wishes from other areas are printed there only when the person switches this on.
   */
  includeEstateInPrint?: boolean;
}

export type BurialPlaceKind = "germany" | "repatriation" | "open";

export interface BurialChoice {
  kind: BurialPlaceKind | "";
  /** Repatriation only: ISO 3166-1 alpha-2 (Kosovo = XK) or "other". */
  country?: string;
  /** Repatriation with "other": the country as text. */
  countryOther?: string;
}

export type BurialCriterion = "near_family" | "fast_burial" | "costs" | "muslim_graveyard" | "eternal_rest" | "homeland";

/**
 * AP22 EA-13.1: burial or repatriation as one guided decision, first wish and alternative as priority.
 * Replaces the four yes/no answers of janazahWishes and burialPreference (D-22), which stay readable.
 */
export interface BurialDecision {
  version: 1;
  first: BurialChoice;
  /** "none": no alternative wanted. */
  alternative: { kind: BurialPlaceKind | "none" | ""; country?: string; countryOther?: string };
  /** Federal state for the German checklist and the burial permit (Leichenpass). */
  bundesland: string;
  transport: "luft" | "strasse" | "unbekannt" | "";
  criteria: BurialCriterion[];
  muslimGraveyard: "wanted" | "if_possible" | "not_important" | "";
  familyGraveStatus: "exists" | "none" | "unknown" | "";
  /** The only free text: additional notes. */
  notes: string;
  /**
   * Set when the person chose the first wish themselves. Until then the decision may be derived from
   * old answers, and a contradiction among them stays visible as "bitte prüfen" (Fable M1).
   */
  firstConfirmed?: boolean;
}

export interface JanazahWishes {
  /** AP22 EA-11/12/14 structured wishes; see JanazahStructuredWishes. */
  wishes?: JanazahStructuredWishes;
  /** AP22 EA-13.1 burial decision; see BurialDecision. */
  burial?: BurialDecision;
  fullName: string;
  birthDate: string;
  locationRegion: string;
  trustedContact: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  peopleToNotify: string;
  mosqueCommunity: string;
  additionalContacts: string;
  islamicBurialDesired: boolean | null;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  noUnnecessaryDelay: boolean | null;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  ghusl: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  preferredGhuslPersons: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  genderSpecificWishes: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  kafan: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  janazahPrayer: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  burialGermany: boolean | null;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  repatriation: "yes" | "no" | "unsure" | "";
  preferredCemetery: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  muslimGraveyard: boolean | null;
  familyGrave: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  burialCountryNotes: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  repatriationNotes: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  documentNotes: string;
  preferredMosque: string;
  preferredFuneralDirector: string;
  culturalExclusions: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  peopleToInclude: string;
  messageToFamily: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  obligationsNotes: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  debtsAmanahNotes: string;
  /** @deprecated AP22 EA-11–14: first version, kept and shown as "Früher eingetragen"; never overwritten. */
  donationWishes: string;
  additionalWishes: string;
}

export type GhuslWasher = "team" | "same_gender_person" | "wife" | "husband" | "undecided";
export type GhuslPresence = "team_only" | "trusted_helper" | "spouse" | "family_decides";
export type KafanCloth = "provided" | "own_prepared";
export type KafanScent = "camphor" | "musk" | "no_preference";

/**
 * AP22 EA-11.2: Ghusl and Kafan, structured, in one place (D-20, D-21). The Janazah assistant and the page
 * "Ghusl & Kafan" edit the same data. Read through ghuslKafanStructured() (lib/vorsorge/ghusl-kafan-wishes.ts).
 */
export interface GhuslKafanStructured {
  version: 1;
  washer: GhuslWasher | "";
  /** With "same_gender_person": who, from "Familie & Kontakte" or by name. */
  washerPeople: PersonRef[];
  presence: GhuslPresence[];
  /** With "trusted_helper": who. */
  presencePeople: PersonRef[];
  cloth: KafanCloth | "";
  /** With "own_prepared": where the cloth is kept. Checked, never a code. */
  clothLocation: string;
  scent: KafanScent | "";
  /** "Weitere Hinweise zur Waschung" (optional, short). */
  ghuslNotes: string;
}

export interface GhuslKafanWishes {
  /** AP22 EA-11.2 structured wishes. */
  wishes?: GhuslKafanStructured;
  /** @deprecated AP22 EA-11.2: free text of the first version, shown as "Früher eingetragen". */
  whoMayBePresent: string;
  /** @deprecated see whoMayBePresent */
  preferredGhuslTeam: string;
  /** Now "Zusätzliche Wünsche zur Würde" below the fixed rules (same field, new label). */
  dignityBoundaries: string;
  /** @deprecated see whoMayBePresent */
  spouseNote: string;
  familyFarewell: "yes" | "no" | "conditional" | "";
  familyFarewellConditions: string;
  notes: string;
}

/** @deprecated AP22 EA-13.1: the burial decision lives in janazahWishes.burial; these answers stay readable as "Früher eingetragen". */
export interface BurialPreference {
  burialGermanyPreferred: boolean | null;
  repatriationPreferred: boolean | null;
  decisionCriteria: string;
  cityPlz: string;
  contactPerson: string;
  costDocumentNotes: string;
  familyNote: string;
}

export interface FuneralWish {
  janazah: JanazahWishes;
  ghuslKafan: GhuslKafanWishes;
  burial: BurialPreference;
}

export type DocumentType =
  | "patientenverfuegung"
  | "vorsorgevollmacht"
  | "betreuungsverfuegung"
  | "testament"
  | "ausweis"
  | "versicherung"
  | "bank"
  | "grundbuch"
  | "bestattungsvorsorge"
  | "organspende"
  | "other";

/** Whether the document exists — the app stores no files, only where they are. */
export type DocumentStatus = "vorhanden" | "fehlt" | "pruefen";

export interface DocumentEntry {
  id: string;
  type: DocumentType;
  title: string;
  location: string;
  status?: DocumentStatus;
  notes?: string;
  reviewStatus?: ReviewStatus;
}

/** Optional amount (AP22 EA-16.1): a number and a currency, never an account number. */
export interface EstateAmount {
  amount?: number;
  /** ISO 4217, e.g. "EUR", "TRY". */
  currency?: string;
}

/**
 * One asset (free section, Vermögensübersicht). AP22 EA-16: more kinds, a contact, a document
 * reference and an optional amount; no account numbers, PINs or passwords (shared secret check).
 */
export interface AssetEntry extends EstateAmount {
  id: string;
  type: "real_estate" | "bank" | "cash" | "investment" | "pension" | "life_insurance" | "gold_silver" | "valuables" | "vehicle" | "business" | "receivable" | "other";
  /** Short name, e.g. "Girokonto bei der Sparkasse". */
  description: string;
  /** @deprecated first version: free text of the value; kept, not printed. New entries use amount/currency. */
  approximateValue?: string;
  locationHint?: string;
  notes?: string;
  /** Real estate only. */
  mortgage?: "ja" | "nein" | "unsicher";
  ownership?: "allein" | "gemeinsam" | "unsicher";
  /** Contact for this asset (bank adviser, tenant, debtor …): a person from "Familie & Kontakte" or a typed name. */
  contactId?: string;
  contactName?: string;
  /** Where the papers are described in "Wichtige Dokumente". */
  documentType?: DocumentType;
}

export type DebtStatus = "open" | "partial" | "settled";

/**
 * One debt, Amanah or open obligation (Plus section). AP22 EA-16: structured fields; the first
 * version's free text stays in `description`, the person as text in `person`.
 */
export interface DebtAmanahItem extends EstateAmount {
  id: string;
  /**
   * debt_owed: own debt · loan: credit/loan · borrowed: borrowed item · entrusted: Amanah · zakat, kaffara,
   * promise, forgiveness: open obligations · debt_owed_to_me and document: kinds of the first version
   * (shown, no longer offered: receivables belong to the assets, documents to "Wichtige Dokumente") ·
   * hint: a note from the filling assistant that still has to be sorted.
   */
  type: "debt_owed" | "loan" | "debt_owed_to_me" | "borrowed" | "entrusted" | "zakat" | "kaffara" | "promise" | "forgiveness" | "document" | "hint";
  /** Short name (new entries) or the free text of the first version. */
  description: string;
  /** Counterpart as text (fallback when the contact is gone). */
  person: string;
  priority: "high" | "medium" | "low";
  counterpartyId?: string;
  documentType?: DocumentType;
  status?: DebtStatus;
  /** Where the papers are. Checked, never a code. */
  locationHint?: string;
  note?: string;
}

export type DebtEntry = DebtAmanahItem;

/** Kinds of the first version of the digital legacy. Kept on older entries; new entries use `category`. */
export type LegacyDigitalType = "email" | "password_manager" | "emergency_access" | "banking" | "paypal" | "subscription" | "social" | "cloud" | "domain" | "file";

/** AP22 EA-18.1 categories (recherche/DIGITALER-NACHLASS.md §3). */
export type DigitalCategory = "email" | "social" | "cloud_photos" | "subscription" | "telecom" | "insurance" | "bank_payment" | "other";

/** What should happen with an account (several may apply). */
export type DigitalTreatment = "delete" | "cancel" | "backup_data" | "keep_memories" | "transfer" | "memorialize" | "undecided";

/** How the family can get access safely. Never the password itself. */
export type DigitalSecureAccess = "pw_manager_emergency" | "provider_legacy_contact" | "sealed_envelope" | "notary_lawyer" | "trusted_person_knows" | "not_arranged";

export interface DigitalProvider {
  /** Known provider, e.g. "google", "gmx". Never guessed from old text. */
  knownId?: string;
  name: string;
}

export interface DigitalLegacyItem {
  id: string;
  /** @deprecated kind of the first version; kept, read through digitalCategoryOf(). */
  type?: LegacyDigitalType;
  /** @deprecated first version: account description. Kept word for word; shown as "Früher eingetragen". */
  description: string;
  /** @deprecated first version: "Wo liegen die Zugangsdaten?". Kept; taken over into secureAccessNote only after the secret check. */
  locationHint: string;
  category?: DigitalCategory;
  /** Finer kind, e.g. "domain", "password_manager", "file". */
  contractType?: string;
  provider?: DigitalProvider;
  /** Short account or contract name. Checked: no more than 4 digits in a row, no IBAN, no password or PIN. */
  reference?: string;
  treatments?: DigitalTreatment[];
  /** Short note to the wish, checked like reference. */
  treatmentNote?: string;
  /** Person from "Familie & Kontakte"; the name is kept as fallback text. */
  trustedPersonId?: string;
  trustedPersonName?: string;
  secureAccess?: DigitalSecureAccess;
  /** E.g. "Notfallzugang bei Person X". Checked, never a password. */
  secureAccessNote?: string;
  /** Placeholder for later letters (EA-18.3, recherche/schreibvorlagen-digital.json); not used yet. */
  templateId?: string;
  /** ISO time of the last change in the new form. */
  updatedAt?: string;
}

export type DigitalAccount = DigitalLegacyItem;

export interface DonationWish {
  id: string;
  type: "sadaqa_jariya" | "zakat" | "general" | "wasiyyah";
  description: string;
  amount?: string;
  recipient?: string;
  notes?: string;
}

export interface ImportantInstruction {
  id: string;
  category: "medical" | "legal" | "religious" | "family" | "financial" | "other";
  title: string;
  content: string;
  priority: "high" | "medium" | "low";
}

export interface InheritanceProfile {
  married: boolean | null;
  spouseAlive: boolean | null;
  sons: number;
  daughters: number;
  parentsAlive: boolean | null;
  siblings: boolean | null;
  stepchildren: boolean | null;
  fosterChildren: boolean | null;
  nonMuslimRelatives: boolean | null;
  realEstate: boolean | null;
  companyGmbH: boolean | null;
  foreignProperty: boolean | null;
  approximateWealth: string;
  debts: string;
  desiredWasiyyah: string;
  desiredSadaqaJariya: string;
  openQuestionsImam: string;
  openQuestionsLawyer: string;
}

export type BarzakhFirstCheck = "debts_amanah" | "will_wasiyya" | "documents" | "digital" | "insurance" | "contracts" | "sadaqa";

export interface BarzakhPlan {
  /** AP22 EA-01.2: what the family should check first, as a list (links to the central areas). */
  firstChecks?: BarzakhFirstCheck[];
  /** Now "Weitere Hinweise, was zuerst zu prüfen ist" after the list (same field). */
  familyFirstCheck: string;
  importantDebtsAmanah: string;
  desiredDuas: string;
  desiredSadaqaJariya: string;
  /** @deprecated D-19: entered once in janazahWishes.culturalExclusions; shown as "Früher eingetragen". */
  culturalExclusions: string;
  peopleToContact: string;
  messageToFamily: string;
}

export interface SadaqaJariyaPlan {
  joinFoerderkreis: boolean | null;
  preferredPot: string;
  monthlyAmount: string;
  oneTimeAmount: string;
  personToVerify: string;
  /** Fable N9 / D-07: the person from "Familie & Kontakte"; personToVerify keeps the name as text. */
  personToVerifyId?: string;
  gemeinsam1Link: string;
}

export interface FamilyMessage {
  /** The letter body. Paragraphs are separated by blank lines. */
  familyLetter: string;
  /** P2.6 letter layout: salutation ("Meine Lieben,"), closing ("In Liebe"), printed name, place. */
  letterGreeting: string;
  letterClosing: string;
  letterSignature: string;
  letterPlace: string;
  /** Print the Basmala above the salutation. Off unless the person chooses it. */
  letterBismillah: boolean;
  /** ISO time of the last change to the letter (greeting, body, closing, signature, place). */
  letterUpdatedAt: string | null;
  whatsappMessage: string;
  conversationGuide: string;
  keyWishesSummary: string;
}

export type YesNoUnsure = "ja" | "nein" | "unsicher" | "";

/**
 * Testament preparation — facts and wishes for a conversation with a lawyer or notary.
 * Never a will, never legal advice. Kept strictly in separate parts.
 */
/**
 * A wish for the conversation with a lawyer or notary. It bequeaths nothing by itself, and nothing
 * in the product says whether it could be legally effective.
 */
export interface BequestWish {
  id: string;
  kind: "amount" | "percent" | "item";
  /** Euro for "amount", percent for "percent". */
  value?: number;
  /** Description for "item". */
  item?: string;
  beneficiary: string;
  beneficiaryKind: "person" | "organisation";
  /** Whether the beneficiary would also inherit. Persons only. */
  alsoHeir: YesNoUnsure;
  note?: string;
}

export interface TestamentPreparation {
  personalWishes: {
    wishes: string;
    charitableWishes: string;
    bequests: BequestWish[];
    /** Wishes for the conversation with a lawyer or notary; they appoint nobody by themselves. */
    executorWish: YesNoUnsure;
    executorPerson: string;
    guardianPerson: string;
    guardianExcluded: string;
  };
  islamicModel: {
    wantsIslamicDistribution: YesNoUnsure;
    preferredSchool: "hanafi" | "maliki" | "shafii" | "hanbali" | "unsicher" | "";
    /** Only for the (locked) model calculation. */
    ownGender: "male" | "female" | "";
    fatherAlive: YesNoUnsure;
    motherAlive: YesNoUnsure;
    grandparentsAlive: YesNoUnsure;
    grandchildrenViaDeceasedSon: YesNoUnsure;
    halfSiblings: YesNoUnsure;
    adoptedChildren: YesNoUnsure;
    moreThanOneSpouse: YesNoUnsure;
    otherRelatives: YesNoUnsure;
    /** Explicit answer, so an untouched child count (default 0) is never read as "no children". */
    hasChildren: YesNoUnsure;
    /** Owner decision 01.12.2026: asked directly when hasChildren is "ja"; null/missing = not answered. */
    sonsCount?: number | null;
    daughtersCount?: number | null;
    /** Special circumstances outside the rule set: any "ja" blocks, "unsicher"/empty is missing. */
    expectedChild: YesNoUnsure;
    unclearParentage: YesNoUnsure;
    missingRelative: YesNoUnsure;
    otherSpecialCircumstances: YesNoUnsure;
  };
  legalFacts: {
    maritalStatus: "ledig" | "verheiratet" | "geschieden" | "verwitwet" | "";
    propertyRegime: "zugewinn" | "guetertrennung" | "guetergemeinschaft" | "unbekannt" | "";
    citizenships: string;
    habitualResidence: "deutschland" | "ausland" | "";
    existingWill: YesNoUnsure;
    jointWillWithSpouse: YesNoUnsure;
    realEstateGermany: YesNoUnsure;
    assetsAbroad: YesNoUnsure;
    assetsAbroadCountries: string;
    businessInterests: YesNoUnsure;
    differentReligionRelatives: YesNoUnsure;
    minorChildren: YesNoUnsure;
  };
  currentStep: number;
}

/** Versioned Vorsorge-Check progress stored in the same folder state. */
export interface CheckProgress {
  schemaVersion: number;
  index: number;
  answers: Record<string, boolean>;
  phase: "intro" | "questions" | "result";
  completedAt?: string;
}

/** The six areas of the guided Vorsorge (dashboard, flow, completion). */
export type VorsorgeAreaId = "notfall" | "familie" | "gesundheit" | "janazah" | "dokumente" | "vermoegen";

/** Fields that can point at a person from "Familie & Kontakte" instead of holding a second copy. */
export type PersonLinkField =
  | "emergencyContact1"
  | "emergencyContact2"
  | "authorizedPerson"
  | "substitutePerson"
  | "preferredGuardian"
  | "janazahTrustedContact";

/** Bookkeeping for the guided Vorsorge. Lives in the same encrypted folder; no own database column. */
export interface VorsorgeMeta {
  /** ISO time of the last change the person made in an area. */
  areaUpdatedAt: Partial<Record<VorsorgeAreaId, string>>;
  /** Step id where the person chose "Später fortsetzen", null when nothing is paused. */
  flowStep: string | null;
  flowPausedAt: string | null;
  /** Field → person id. The field keeps its own text, so removing the link never loses it. */
  personLinks: Partial<Record<PersonLinkField, string>>;
  /** ISO time the person last confirmed "my details are still correct". */
  reviewedAt?: string | null;
}

/** Progress through the conversation guide; kept in the folder so it survives sign-out (P2.5-D). */
export interface ConversationTopicProgress {
  checkedQuestionIds: string[];
  starredQuestionIds: string[];
  notes: string;
}

export interface FamilyTalkTask {
  id: string;
  who: string;
  what: string;
  done: boolean;
}

/**
 * One conversation the person had with relatives. A record of what was said and agreed;
 * it gives nobody access to anything and is no power of attorney.
 */
export interface FamilyTalk {
  id: string;
  /** ISO date (YYYY-MM-DD) or "" when not known. */
  date: string;
  /** Ids from familyMembers who took part. */
  personIds: string[];
  /** Others who took part (free text). */
  otherPeople: string;
  topicIds: string[];
  tasks: FamilyTalkTask[];
  /** Document types the relatives should know about. */
  documentsToKnow: DocumentType[];
  /** Whether the place of the originals was explained: "ja", "teilweise", "nein" or "" (not stated). */
  storageExplained: "ja" | "teilweise" | "nein" | "";
  openPoints: string;
}

export interface FamilyConversation {
  topics: Record<string, ConversationTopicProgress>;
  talks: FamilyTalk[];
}

export interface AmanahOrdnerData {
  schemaVersion: number;
  userProfile: UserProfile;
  checkProgress: CheckProgress;
  familyMembers: FamilyMember[];
  emergencyCard: EmergencyCard;
  medicalWishes: MedicalWishes;
  powerOfAttorney: PowerOfAttorney;
  careDirective: CareDirective;
  janazahWishes: JanazahWishes;
  ghuslKafan: GhuslKafanWishes;
  burialPreference: BurialPreference;
  inheritanceProfile: InheritanceProfile;
  testamentPreparation: TestamentPreparation;
  documents: DocumentEntry[];
  assets: AssetEntry[];
  debtsAmanah: DebtEntry[];
  digitalLegacy: DigitalAccount[];
  donations: DonationWish[];
  importantInstructions: ImportantInstruction[];
  barzakhPlan: BarzakhPlan;
  sadaqaJariya: SadaqaJariyaPlan;
  familyMessage: FamilyMessage;
  familyConversation: FamilyConversation;
  selectedPath: string;
  /** Slugs of saved knowledge articles (free knowledge centre). */
  knowledgeBookmarks: string[];
  vorsorgeMeta: VorsorgeMeta;
  lastSaved: string | null;
  reviewStatus: ReviewStatus;
}

export type ModuleId =
  | "notfallkarte"
  | "krankheit"
  | "vollmacht"
  | "betreuung"
  | "janazah"
  | "ghusl-kafan"
  | "bestattung"
  | "testament"
  | "schulden-amanah"
  | "digitaler-nachlass"
  | "barzakh"
  | "sadaqa-jariya"
  | "familie";

export interface ModuleConfig {
  id: ModuleId;
  title: string;
  description: string;
  icon: string;
  path: string;
  criticalFields: string[];
  requiredFields?: string[];
  warningFields?: string[];
}

export function getFuneralWish(data: Pick<AmanahOrdnerData, "janazahWishes" | "ghuslKafan" | "burialPreference">): FuneralWish {
  return {
    janazah: data.janazahWishes,
    ghuslKafan: data.ghuslKafan,
    burial: data.burialPreference,
  };
}
