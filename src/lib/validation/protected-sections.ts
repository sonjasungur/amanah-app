/**
 * Folder sections whose texts may never take a new "sicher" secret (owner order 01.12.2026). The
 * server refuses such writes (lib/server/secret-write-check.ts); forms of these sections use the
 * protected text fields, so the person sees why before anything is sent.
 */
export const PROTECTED_SECTIONS = [
  "janazahWishes",
  "ghuslKafan",
  "burialPreference",
  "debtsAmanah",
  "assets",
  "sadaqaJariya",
  "donations",
  "barzakhPlan",
  "digitalLegacy",
  "powerOfAttorney",
] as const;

/**
 * Fable S7 / owner "sämtliche betroffenen Formulare": every section with texts of the person. The
 * server checks new texts in all of them and every output cleans all of them. Not listed: technical
 * sections without free text (schema version, check progress, chosen path, bookmarks, meta, review
 * status, last saved).
 */
export const SECRET_CHECKED_SECTIONS = [
  ...PROTECTED_SECTIONS,
  "familyMessage",
  "emergencyCard",
  "medicalWishes",
  "careDirective",
  "documents",
  "inheritanceProfile",
  "testamentPreparation",
  "importantInstructions",
  "familyMembers",
  "userProfile",
  "familyConversation",
] as const;

/** Keys whose values are ids, dates or times, never free text. */
export const NOT_FREE_TEXT_KEY = /(^id$|Id$|Ids$|^birthDate$|Date$|At$|^updatedAt$|^lastSaved$)/;

export function isProtectedSection(section: string): boolean {
  return (SECRET_CHECKED_SECTIONS as readonly string[]).includes(section);
}
