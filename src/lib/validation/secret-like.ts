/**
 * Adapter (owner order 01.12.2026): the rules live only in secret-guard.ts. This file keeps the
 * older interface (kinds and plain-language messages) for callers from Welle 2 A. Every hit of the
 * central check, "sicher" or "verdacht", counts here, so nothing is weaker than before.
 * It never logs or returns the matched value. Phone numbers are not flagged.
 */
import { SECRET_WITHHELD as WITHHELD, detectSecrets, type SecretArt } from "@/lib/validation/secret-guard";

export type SecretFindingKind = "keyword_value" | "iban" | "card_number" | "seed_phrase" | "pin_code" | "long_number";

export interface SecretFinding {
  kind: SecretFindingKind;
  /** Plain-language message for the person; never contains the matched value. */
  message: string;
}

export const SECRET_MESSAGES: Record<SecretFindingKind, string> = {
  keyword_value: "Das sieht nach einem Passwort, einer PIN oder einem Zugangscode aus. Bitte trage nur ein, wo deine Familie sicher herankommt, nie den Code selbst.",
  iban: "Das sieht nach einer IBAN oder Kontonummer aus. Bitte nenne nur die Bank, nicht die Nummer.",
  card_number: "Das sieht nach einer Kartennummer aus. Bitte nenne nur den Anbieter, nicht die Nummer.",
  seed_phrase: "Das sieht nach einer Wiederherstellungsphrase (Seed) aus. Bitte trage sie hier nie ein.",
  pin_code: "Das sieht nach einer PIN, TAN oder einem Zahlencode aus. Bitte trage den Code hier nie ein.",
  long_number: "Bitte keine langen Nummern: höchstens 4 Ziffern am Stück, z. B. die letzten 4 Ziffern einer Vertragsnummer.",
};

/** Printed instead of a text that looks like a password, PIN or account number (Datenlandkarte §7 R-9). */
export const SECRET_WITHHELD = WITHHELD;

const KIND_OF: Record<SecretArt, SecretFindingKind> = {
  iban: "iban",
  karte: "card_number",
  pin: "pin_code",
  tan: "pin_code",
  passwort: "keyword_value",
  zugangscode: "keyword_value",
  wiederherstellungscode: "keyword_value",
  "lange-ziffernfolge": "long_number",
};

export interface SecretCheckOptions {
  /** Reference fields (contract or customer reference): no more than 4 digits in a row. */
  maxDigitsInRow?: number;
}

/** All findings for one text. Empty when nothing looks like a secret. */
export function findSecretLike(text: string | null | undefined, options: SecretCheckOptions = {}): SecretFinding[] {
  const kinds = new Set<SecretFindingKind>();
  for (const hit of detectSecrets(text, options)) {
    const seed = hit.art === "wiederherstellungscode" && hit.start === (text ?? "").search(/\S/) && /^[a-z\s]+$/.test((text ?? "").trim());
    kinds.add(seed ? "seed_phrase" : KIND_OF[hit.art]);
    // "PIN=1234" or "TAN: 123456": a keyword with a value, as the first version reported it.
    if ((hit.art === "pin" || hit.art === "tan") && /[:=]/.test((text ?? "").slice(hit.start, hit.ende))) kinds.add("keyword_value");
  }
  return [...kinds].map((kind) => ({ kind, message: SECRET_MESSAGES[kind] }));
}

export function isSecretLike(text: string | null | undefined, options?: SecretCheckOptions): boolean {
  return detectSecrets(text, options).length > 0;
}

/**
 * Walks any value (a folder section, an import) and returns the paths of strings that look like
 * secrets. Only paths and kinds come back, never the values, so the result can be shown or logged.
 */
export function scanForSecrets(value: unknown, path = "", out: { path: string; kinds: SecretFindingKind[] }[] = []): { path: string; kinds: SecretFindingKind[] }[] {
  if (typeof value === "string") {
    const findings = findSecretLike(value);
    if (findings.length) out.push({ path, kinds: findings.map((f) => f.kind) });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => scanForSecrets(v, `${path}[${i}]`, out));
  } else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) scanForSecrets(v, path ? `${path}.${key}` : key, out);
  }
  return out;
}
