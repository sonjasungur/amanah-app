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
  // AP22 EA-08 / Fable 1-M1: the new and remaining free texts of "Krankheit" and "Betreuung".
  "medicalWishes",
  "careDirective",
] as const;

export function isProtectedSection(section: string): boolean {
  return (PROTECTED_SECTIONS as readonly string[]).includes(section);
}
