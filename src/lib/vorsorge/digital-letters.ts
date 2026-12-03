import type { AmanahOrdnerData, DigitalCategory, DigitalLegacyItem } from "@/lib/domain/types";
import { formatDisplayDate, toIsoDate } from "@/lib/utils/date-input";
import { isSecretLike } from "@/lib/validation/secret-like";
import { digitalTitle } from "@/lib/vorsorge/digital-legacy";

/**
 * AP22 EA-18.3: prefilled letters and e-mail drafts for the digital legacy
 * (recherche/schreibvorlagen-digital.json, unreviewed draft of 27.11.2026, copied unchanged).
 *
 * Wasiyya sends nothing and cancels nothing. Contract, customer, phone, policy and membership numbers
 * are typed by the relatives when the letter is made and are never stored in the folder.
 *
 * Client-safe: types and pure functions. The templates are an unreviewed legal draft and stay on the
 * server (lib/vorsorge/digital-letter-templates.ts, /api/digitaler-nachlass/vorlagen); they are sent
 * only with the preview switch.
 */

export interface LetterTemplate {
  id: string;
  titel: string;
  kategorie: string[];
  art: "brief" | "brief_oder_formular" | "hinweis_formular";
  platzhalter: string[];
  betreff: string;
  text: string;
  schritte?: string[];
  anlagen: string[];
  versandweg: string[];
  anbieter_links?: Record<string, string>;
  hinweise: string[];
  quelle: string[];
}

export interface LetterHead {
  absender: string;
  empfaenger: string;
}

/** What /api/digitaler-nachlass/vorlagen sends with the preview switch. */
export interface LetterTemplateSet {
  /** "UNGEPRÜFT – Entwurf zur anwaltlichen Prüfung …" */
  status: string;
  /** Usage rule of the template file (grundregel). */
  rule: string;
  /** Set by the server: every template sent is released (RC-N6). */
  freigegeben?: boolean;
  briefkopf: LetterHead;
  vorlagen: LetterTemplate[];
}

/** RC-N6: status line of a set whose templates are all released (replaces the draft mark of the file). */
export const LETTER_STATUS_RELEASED = "Freigegeben nach fachlicher Prüfung. Keine Rechtsberatung.";

/** Typed when the letter is made, never stored (schreibvorlagen-digital.json, platzhalter_definition). */
export const NOT_STORED_FIELDS = ["vertragsnummer", "kundennummer", "rufnummer", "versicherungsscheinnummer", "mitgliedsnummer"] as const;
export type NotStoredField = (typeof NOT_STORED_FIELDS)[number];

/** Also typed by the relatives (not numbers, but not known in advance). */
export const RELATIVE_FIELDS = ["todestag", "verstorbene_person.anschrift", "anbieter.anschrift", "email_adresse_konto", "absender.anschrift", "absender.email", "ort"] as const;

export const FIELD_LABELS: Record<string, string> = {
  vertragsnummer: "Vertrags- oder Kundennummer",
  kundennummer: "Kundennummer",
  rufnummer: "Rufnummer",
  versicherungsscheinnummer: "Versicherungsscheinnummer",
  mitgliedsnummer: "Mitgliedsnummer",
  todestag: "Todestag",
  "verstorbene_person.anschrift": "Letzte Anschrift der verstorbenen Person",
  "anbieter.anschrift": "Anschrift des Anbieters",
  email_adresse_konto: "E-Mail-Adresse des Kontos",
  "absender.name": "Absender: Name",
  "absender.anschrift": "Absender: Anschrift",
  "absender.email": "Absender: E-Mail",
  "absender.telefon": "Absender: Telefon",
  "absender.rolle": "Absender: Rolle",
  ort: "Ort",
  datum: "Datum",
};

export const SENDER_ROLES = [
  "Erbe/Erbin",
  "für die Erbengemeinschaft",
  "Testamentsvollstrecker/in",
  "Bevollmächtigte/r (Vollmacht über den Tod hinaus)",
  "Angehörige/r (nur Mitteilung)",
] as const;

/** Templates that fit the category of an entry; the general cancellation letter as fallback. */
export function templatesFor(all: readonly LetterTemplate[], category: DigitalCategory): LetterTemplate[] {
  const fitting = all.filter((t) => t.kategorie.includes(category));
  const general = all.filter((t) => t.id === "kuendigung-todesfall-allgemein" && !fitting.includes(t));
  return [...fitting, ...general];
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const clean = (v: string): string => (v && !isSecretLike(v) ? v : "");

/**
 * Values Wasiyya can suggest from the folder: name and birth date of the person, provider, account
 * name, and the sender from the trusted person of the entry. Everything else is typed by the relatives.
 */
export function prefillValues(data: Pick<AmanahOrdnerData, "emergencyCard" | "userProfile" | "familyMembers">, item: DigitalLegacyItem, now = new Date()): Record<string, string> {
  const name = text(data.emergencyCard?.name) || text(data.userProfile?.name);
  const birthIso = toIsoDate(text(data.emergencyCard?.birthDate) || text(data.userProfile?.birthDate) || "") ?? "";
  const person = item.trustedPersonId ? data.familyMembers?.find((m) => m.id === item.trustedPersonId) : undefined;
  return {
    "verstorbene_person.name": name,
    "verstorbene_person.geburtsdatum": birthIso ? formatDisplayDate(birthIso) : "",
    "anbieter.name": clean(text(item.provider?.name) || digitalTitle(item)),
    konto_bezeichnung: clean(text(item.reference)),
    "absender.name": text(person?.name) || text(item.trustedPersonName),
    "absender.telefon": text(person?.phone),
    datum: now.toLocaleDateString("de-DE"),
  };
}

/** The placeholders of a template, plus the letterhead for letters. */
export function placeholdersOf(t: LetterTemplate, head: LetterHead): string[] {
  const own = new Set(t.platzhalter);
  for (const m of `${t.betreff}\n${t.text}`.matchAll(/\{\{([^}]+)\}\}/g)) own.add(m[1]);
  if (t.art !== "hinweis_formular") for (const m of `${head.absender}\n${head.empfaenger}`.matchAll(/\{\{([^}]+)\}\}/g)) own.add(m[1]);
  return [...own];
}

const fill = (template: string, values: Record<string, string>): string =>
  template.replace(/\{\{([^}]+)\}\}/g, (_m, key: string) => values[key]?.trim() || `[${FIELD_LABELS[key] ?? key}]`);

export interface FilledLetter {
  subject: string;
  /** Letterhead (sender, recipient) for letters; empty for online forms. */
  head: string;
  body: string;
  /** Everything as one text, for print, file and clipboard. */
  full: string;
}

/** Fills a template. Missing values stay visible as "[…]", so nothing is sent half-finished by accident. */
export function fillLetter(t: LetterTemplate, letterHead: LetterHead, values: Record<string, string>): FilledLetter {
  const subject = t.betreff ? fill(t.betreff, values) : "";
  const head = t.art === "hinweis_formular" ? "" : `${fill(letterHead.absender, values)}\n\n${fill(letterHead.empfaenger, values)}`;
  const body = fill(t.text, values);
  const full = [head, subject && `Betreff: ${subject}`, body].filter(Boolean).join("\n\n");
  return { subject, head, body, full };
}

/** Mail programs cut long links; above this length the text is copied instead. */
export const MAILTO_MAX = 1800;

/** mailto: without recipient (the relatives choose it), or null when the text is too long. */
export function mailtoHref(letter: FilledLetter): string | null {
  const href = `mailto:?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(letter.body)}`;
  return href.length <= MAILTO_MAX ? href : null;
}

/** The provider's help page for online forms (social networks), if known. */
export function providerLink(t: LetterTemplate, item: DigitalLegacyItem): string | null {
  const id = item.provider?.knownId;
  return (id && t.anbieter_links?.[id]) || null;
}
