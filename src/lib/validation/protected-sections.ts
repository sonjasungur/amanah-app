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
  // AP22 EA-08 / Fable 1-M1: the free texts of "Krankheit" and "Betreuung" (checked once, K-N8).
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

/** Keys whose values are ids (never printed, not checked). */
export const ID_KEY = /(^id$|Id$|Ids$)/;

/**
 * Keys whose values are dates or times (Fable N28): the server accepts only a date there, outputs
 * check them like every text.
 */
export const DATE_KEY = /(^birthDate$|Date$|At$|^lastSaved$)/;

/** Empty, ISO date or time (2026-12-01, 2026-12, 2026-12-01T10:00:00.000Z) or German date (01.12.2026). */
const DATE_VALUE = /^(?:|\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?|\d{1,2}\.\d{1,2}\.\d{4})$/;

export function isDateValue(value: string): boolean {
  return DATE_VALUE.test(value.trim());
}

export function isProtectedSection(section: string): boolean {
  return (SECRET_CHECKED_SECTIONS as readonly string[]).includes(section);
}
