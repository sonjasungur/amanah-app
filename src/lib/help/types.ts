/**
 * AP22 EA-01.3: the shared help module (ⓘ) for form fields. These types are safe for client code;
 * the texts themselves stay on the server (lib/help/registry.ts) and reach the browser only through
 * /api/help/[id], so unreviewed religious, medical and legal texts are never part of the client bundle.
 */
import { HELP_FIELD_IDS, isHelpFieldId, type HelpArea, type HelpFieldId } from "./field-ids";

export { HELP_FIELD_IDS, HELP_FIELD_INFO, isHelpFieldId, type HelpArea, type HelpFieldId, type HelpFieldInfo } from "./field-ids";

/**
 * The first three ids (Welle 2 Teil A) reuse older texts word for word and are still attached to three
 * Ghusl/Kafan fields. They are superseded by the researched ids "ghuslKafan.whoMayBePresent",
 * "janazah.preferredGhuslPersons" and "ghuslKafan.dignityBoundaries" and stay only until the forms switch.
 */
export const FIELD_HELP_IDS = ["ghusl-waschung", "ghusl-anwesende", "ghusl-wuerde"] as const;
export type LegacyFieldHelpId = (typeof FIELD_HELP_IDS)[number];

/** Every id the help module answers: the three older ones and the 32 researched ones (HELP_FIELD_IDS). */
export type FieldHelpId = LegacyFieldHelpId | HelpFieldId;
export const ALL_FIELD_HELP_IDS: readonly FieldHelpId[] = [...FIELD_HELP_IDS, ...HELP_FIELD_IDS];

/** "ungeprueft" until a documented specialist review; shown on every help box. */
export type FieldHelpReview = "ungeprueft" | "geprueft";

export interface FieldHelpSource {
  text: string;
  /** Only https links or internal paths. */
  href?: string;
  /** Kind of source, e.g. "Qurʾān", "Hadith (Ṣaḥīḥ al-Buḫārī)". */
  art?: string;
  /** Grading of a hadith, as the research gives it. */
  bewertung?: string;
  /** German rendering in the sense of the source, as the research gives it. */
  sinngemaess?: string;
}

/** One help text, as stored on the server (read from lib/help/content/hilfetexte-*.json). */
export interface FieldHelpEntry {
  id: string;
  /** The term, plainly explained. */
  begriff: string;
  /** Islamic guidance, as far as the sources say. */
  vorgabe?: string;
  /** Differing views of scholars or schools. */
  auffassungen?: string;
  /** Where there is room for own decisions. */
  spielraum?: string;
  /** "Was du entscheidest": what the person decides in this field. */
  entscheidung?: string;
  /** When to ask a scholar or another specialist. */
  fachauskunft?: string;
  /** Example entries. */
  beispiele?: string[];
  /** A fixed note, e.g. "Das ist keine Patientenverfügung." */
  hinweis?: string;
  quellen: FieldHelpSource[];
  /** Knowledge-centre article (/wissen/zentrum/artikel/[slug]); linked only when the article is reachable. */
  artikelSlug?: string;
  /** Kinds of statements in the text; medical and legal parts are marked in the help box. */
  bereiche: HelpArea[];
  /**
   * Parts that may be shown without review and outside the preview. The term and "Was du entscheidest" only, and
   * only where the entry carries no religious, medical or legal statement (owner decision 01.12.2026).
   */
  unkritisch: ("begriff" | "entscheidung")[];
  pruefstatus: FieldHelpReview;
  /** Where the text comes from (file), so it can be traced and replaced. */
  herkunft: string;
  /** Version after the source check; an editorial release names exactly this version. */
  version?: string;
  /** Parts the source check withheld (never delivered); `until` names the owner question they wait for. */
  zurueckgestellt?: { teil: string; until: string | null; partial: boolean }[];
}

/** What the browser gets. Without review and outside the preview, only the parts in `unkritisch` are sent. */
export interface FieldHelpView {
  id: string;
  begriff?: string;
  entscheidung?: string;
  vorgabe?: string;
  auffassungen?: string;
  spielraum?: string;
  fachauskunft?: string;
  beispiele?: string[];
  hinweis?: string;
  quellen: FieldHelpSource[];
  artikelHref?: string;
  bereiche: HelpArea[];
  /**
   * Fable 1-M3 (EA-01.4): which subject area each delivered part belongs to, so religious, medical and legal
   * statements are told apart per part, not only by a note at the end of the box.
   */
  teilBereiche?: Partial<Record<"begriff" | "vorgabe" | "auffassungen" | "spielraum" | "entscheidung" | "fachauskunft" | "hinweis" | "beispiele" | "quellen", HelpArea[]>>;
  pruefstatus: FieldHelpReview;
  /** True when parts are withheld until review. */
  restricted: boolean;
}

export const REVIEW_LABEL: Record<FieldHelpReview, string> = {
  ungeprueft: "Noch nicht fachlich geprüft",
  geprueft: "Fachlich geprüft",
};

/** Marks for medical and legal content in the help box. */
/** Short labels shown next to each part of the help box (Fable 1-M3). */
export const AREA_LABEL: Record<HelpArea, string> = { islamisch: "Islam", medizinisch: "Medizin", rechtlich: "Recht" };

export const AREA_NOTE: Record<Exclude<HelpArea, "islamisch">, string> = {
  medizinisch: "Enthält medizinische Angaben – keine ärztliche Beratung.",
  rechtlich: "Enthält rechtliche Angaben – keine Rechtsberatung.",
};

export function isFieldHelpId(id: string): id is FieldHelpId {
  return (FIELD_HELP_IDS as readonly string[]).includes(id) || isHelpFieldId(id);
}
