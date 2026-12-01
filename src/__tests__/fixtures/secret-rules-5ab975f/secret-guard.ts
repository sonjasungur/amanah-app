/* Frozen copy of the rule set at commit 5ab975f, only for the regression test of Fable S2 (ap22-welle2b-fable4.test.tsx). Not used by the app. */
import { SECRET_MESSAGES, SECRET_WITHHELD, findSecretLike, type SecretFinding } from "./secret-like";

/**
 * Fable R2/N17: a stricter check for free texts of the Vorsorge forms, built on the shared check
 * (secret-like.ts, unchanged). It also catches the beginnings of secrets that appear while typing
 * (PIN/Code with 3 or more digits, an IBAN beginning, a long run of digits), so neither the form
 * stores them nor a printout shows them. Phone numbers (starting with + or 0) are not taken for card
 * numbers, except right after PIN/Code.
 */

/** Phone numbers: + or 0 at the start, at least 8 digits, not right after PIN/TAN/Code. */
const PHONE = /(?<!(?:pin|puk|tan|code|kombination)\s*(?:ist|lautet|nr\.?|nummer)?\s*[:=-]?\s*)(?:\+|\b0)\d[\d \-/()]{6,}\d/giu;
/** PIN, TAN, Code … followed by 3 or more digits (also an unfinished PIN while typing). */
const PIN_PART = /(?:^|[^\p{L}])(?:pin|puk|tan|code|kombination|zahlenschloss)\s*(?:ist|lautet|nr\.?|nummer)?\s*[:=-]?\s*\d{3,}/iu;
/** Beginning of an IBAN: two letters, two check digits, then at least 4 digits. */
const IBAN_PART = /\b[A-Z]{2}\d{2}[ ]?\d{4}/i;
/** 12 or more digits in a row (spaces or dashes allowed), e.g. a card number while it is being typed. */
const LONG_DIGITS = /\d(?:[ -]?\d){11,}/;

export function withoutPhoneNumbers(text: string): string {
  return text.replace(PHONE, " ");
}

export function secretFindings(text: string | null | undefined): SecretFinding[] {
  if (!text || !text.trim()) return [];
  const rest = withoutPhoneNumbers(text);
  const findings = findSecretLike(rest);
  if (findings.length) return findings;
  if (PIN_PART.test(rest)) return [{ kind: "pin_code", message: SECRET_MESSAGES.pin_code }];
  if (IBAN_PART.test(rest)) return [{ kind: "iban", message: SECRET_MESSAGES.iban }];
  if (LONG_DIGITS.test(rest)) return [{ kind: "card_number", message: SECRET_MESSAGES.card_number }];
  return [];
}

export function looksSecret(text: string | null | undefined): boolean {
  return secretFindings(text).length > 0;
}

/** For outputs: the trimmed text, the withheld notice, or null when empty. */
export function printSafe(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  return looksSecret(t) ? SECRET_WITHHELD : t;
}
