/**
 * THE single rule set for secrets in free texts (owner order 01.12.2026, Fable R2–R5, N19–N21).
 * Forms, server APIs and every output use only this module; secret-like.ts is a thin adapter on top.
 *
 * Result per hit: class ("sicher" = high confidence, "verdacht" = looks similar), kind and position
 * (start/end in the original text). The matched value is never returned, logged or put into messages.
 *
 * - sicher: IBAN with a valid check sum (international length table), card number with 12–19 digits
 *   and a valid Luhn sum, PIN/TAN/PUK with a value, password words with a value (also alphanumeric),
 *   access, recovery or seed codes with a value, a 12/24-word recovery phrase.
 * - verdacht: IBAN or card form with an invalid check sum, a generic "…-Code" with 4+ digits
 *   (e.g. "Tresor-Code ist 887766"), and, only where asked for (maxDigitsInRow), long runs of digits.
 * - Never sicher: phone numbers, postcodes, amounts, dates, file and reference numbers, Qurʾān verses,
 *   "Zip-Code", "QR-Code".
 * Separators (any whitespace, . / - _) between characters do not hide a number.
 */

export type SecretClass = "sicher" | "verdacht";
export type SecretArt = "iban" | "karte" | "pin" | "tan" | "passwort" | "zugangscode" | "wiederherstellungscode" | "lange-ziffernfolge";

export interface SecretHit {
  klasse: SecretClass;
  art: SecretArt;
  start: number;
  ende: number;
}

export interface DetectOptions {
  /** Reference fields: more digits in a row than this is "verdacht" (lange-ziffernfolge). */
  maxDigitsInRow?: number;
}

export const ART_LABELS: Record<SecretArt, string> = {
  iban: "IBAN",
  karte: "Kartennummer",
  pin: "PIN",
  tan: "TAN",
  passwort: "Passwort",
  zugangscode: "Zugangscode",
  wiederherstellungscode: "Wiederherstellungscode",
  "lange-ziffernfolge": "lange Nummer",
};

/** Separators allowed between the characters of a number. */
const SEP = "[\\s.\\/\\-_]*";
const compact = (s: string) => s.replace(/[\s.\/\-_]/g, "").toUpperCase();

/** IBAN lengths per country (SWIFT IBAN registry; subset incl. all countries of the target group). */
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28,
  DZ: 26, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23,
  IQ: 23, IR: 26, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MA: 28, MC: 27, MD: 24,
  ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SD: 18,
  SE: 24, SI: 19, SK: 24, SM: 27, SN: 28, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

function mod97(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of code) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/** End position in the original text after `count` compact characters from `from`. */
function endAfter(text: string, from: number, count: number): number {
  let seen = 0;
  for (let i = from; i < text.length; i++) {
    if (/[\s.\/\-_]/.test(text[i])) continue;
    seen++;
    if (seen === count) return i + 1;
  }
  return text.length;
}

function ibanHits(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  // Unicode letter boundary: "Büro 0711 …" is no Romanian IBAN.
  const re = new RegExp(`(?<![\\p{L}\\d])([A-Za-z]{2})${SEP}(\\d)${SEP}(\\d)((?:${SEP}[A-Za-z0-9]){8,32})`, "gu");
  for (const m of text.matchAll(re)) {
    const country = m[1].toUpperCase();
    const length = IBAN_LENGTHS[country];
    if (!length) continue;
    const c = compact(m[0]);
    const candidate = c.slice(0, length);
    const bban = candidate.slice(4);
    const digits = bban.replace(/\D/g, "").length;
    // Words after a short number ("AZ12 3456 beim Amtsgericht") are no IBAN: the account part is mostly digits.
    if (digits < Math.min(8, bban.length) || bban.length - digits > 8) continue;
    const start = m.index!;
    if (candidate.length === length && /^[A-Z0-9]+$/.test(candidate)) {
      hits.push({ klasse: mod97(candidate) ? "sicher" : "verdacht", art: "iban", start, ende: endAfter(text, start, length) });
    } else if (candidate.length >= 12) {
      // The beginning of an IBAN (country, check digits, 8+ digits): suspicious, never harmless.
      hits.push({ klasse: "verdacht", art: "iban", start, ende: endAfter(text, start, candidate.length) });
    }
  }
  return hits;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Words that make a number a phone number, reference or book number, not a card. */
const NOT_A_CARD_BEFORE = /(?:tel|telefon|fon|fax|mobil|handy|whatsapp|isbn|issn|az|aktenzeichen|gz|geschäftszeichen|ref|referenz|rechnung|steuer-?id|steuernummer|ust-?id|plz)\.?\s*(?:nr\.?|nummer)?\s*[:.]?\s*$/i;
/** An amount or count after the number. */
const AMOUNT_AFTER = /^\s*(?:€|euro|eur|stück|stk|mal|jahre|tage|kg|km|m²|qm|%)/i;

function cardHits(text: string, taken: SecretHit[]): SecretHit[] {
  const hits: SecretHit[] = [];
  const re = new RegExp(`(?<![\\d+A-Za-z])\\d(?:${SEP}\\d){11,18}(?!${SEP}\\d)`, "g");
  for (const m of text.matchAll(re)) {
    const start = m.index!;
    const ende = start + m[0].length;
    if (taken.some((h) => start < h.ende && ende > h.start)) continue;
    const digits = m[0].replace(/\D/g, "");
    if (digits[0] === "0") continue; // phone numbers and account numbers with leading zero
    const groups = m[0].split(/[\s.\/\-_]+/).filter(Boolean);
    if (groups.every((g) => /^(19|20)\d\d$/.test(g))) continue; // a list of years
    if (NOT_A_CARD_BEFORE.test(text.slice(Math.max(0, start - 30), start))) continue;
    if (AMOUNT_AFTER.test(text.slice(ende))) continue;
    if (/^(\d)\1+$/.test(digits)) continue;
    hits.push({ klasse: luhn(digits) ? "sicher" : "verdacht", art: "karte", start, ende });
  }
  return hits;
}

type KeywordRule = { re: RegExp; art: SecretArt; kind: "digits" | "value" };

/** No letter before or after the keyword, so "Spinat", "Pinnwand" or enum values like "password_manager" do not count. */
const B = "(?<![\\p{L}_])"; // "Tresor-PIN", "WLAN-Passwort" count; "password_manager" does not
const KEYWORDS: KeywordRule[] = [
  { re: new RegExp(`${B}(?:pin|puk)(?![\\p{L}_\\-])`, "giu"), art: "pin", kind: "digits" },
  { re: new RegExp(`${B}tan(?![\\p{L}_\\-])`, "giu"), art: "tan", kind: "digits" },
  { re: new RegExp(`${B}(?:master-?passwort|master-?password|passwort|password|passwd|kennwort|passcode|passphrase)(?![\\p{L}_\\-])`, "giu"), art: "passwort", kind: "value" },
  { re: new RegExp(`${B}(?:zugangscode|zugangsdaten|login-?code|sicherheitscode)(?![\\p{L}_\\-])`, "giu"), art: "zugangscode", kind: "value" },
  { re: new RegExp(`${B}(?:wiederherstellungs(?:code|schlüssel|phrase)|recovery[- ]?(?:code|key|phrase)|seed(?:[- ]?phrase)?)(?![\\p{L}_\\-])`, "giu"), art: "wiederherstellungscode", kind: "value" },
];

/** Words that introduce a place or a hint, not a value ("Passwort: im Passwort-Manager"). */
const HINT_WORDS = /^(?:im|in|beim|bei|liegt|steht|ist|sind|hat|weiß|kennt|bitte|siehe|auf|unter|vom|von|der|die|das|den|dem|ein|eine|meine?[mnrs]?|nicht|kein|keine|notfall\S*|tresor|umschlag|ordner|safe|manager|-)$/i;

function keywordHits(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const rule of KEYWORDS) {
    for (const m of text.matchAll(rule.re)) {
      const start = m.index!;
      const after = text.slice(start + m[0].length);
      const lead = after.match(/^\s*(?:(?:ist|lautet|nr\.?|nummer)\s*)?([:=])?\s*/i)!;
      const hasColon = Boolean(lead[1]);
      const rest = after.slice(lead[0].length);
      const valueStart = start + m[0].length + lead[0].length;
      if (rule.kind === "digits") {
        const digits = rest.match(new RegExp(`^\\d(?:${SEP}\\d){2,}`));
        if (digits) {
          // "Pin 300 Euro an die Tafel" is an amount, not a PIN.
          if (!AMOUNT_AFTER.test(rest.slice(digits[0].length))) hits.push({ klasse: "sicher", art: rule.art, start, ende: valueStart + digits[0].length });
          continue;
        }
      }
      const token = rest.match(/^\S{3,}/);
      if (!token) continue;
      const value = token[0].replace(/[.,;!?)]+$/, "");
      if (HINT_WORDS.test(value) || value.length < 3) continue;
      const strong = /\d/.test(value) || /[^\p{L}\-]/u.test(value);
      const alone = /^\s*(?:$|[,;.\n])/.test(rest.slice(token[0].length));
      // A value with a digit or symbol, or after ":"/"=" a single word that stands alone ("Kennwort = geheim").
      if (strong || (hasColon && alone)) hits.push({ klasse: "sicher", art: rule.art, start, ende: valueStart + token[0].length });
    }
  }
  return hits;
}

/** A generic "…-Code" with 4+ digits (e.g. "Tresor-Code ist 887766"): suspicious, never sicher. */
const GENERIC_CODE = new RegExp(`(?<!(?:zip|qr|post|bar|promo|gutschein|rabatt|plz|aktions|ean|iso|farb|html|quell|source|status|fehler|area|country|länder)-?)(?<![\\p{L}])code(?![\\p{L}])\\s*(?:ist|lautet|nr\\.?|nummer)?\\s*[:=]?\\s*\\d(?:${SEP}\\d){3,}`, "giu");
const GENERIC_CODE_PREFIXED = new RegExp(`(?<![\\p{L}])(?:tresor|safe|schließfach|zahlenschloss|kombination|tür|alarm|garagen)-?code\\s*(?:ist|lautet)?\\s*[:=]?\\s*\\d(?:${SEP}\\d){3,}`, "giu");

function genericCodeHits(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  for (const re of [GENERIC_CODE_PREFIXED, GENERIC_CODE]) {
    for (const m of text.matchAll(re)) hits.push({ klasse: "verdacht", art: "pin", start: m.index!, ende: m.index! + m[0].length });
  }
  return hits;
}

/** 12/15/18/21/24 short lowercase words and nothing else: a recovery phrase. */
function seedHit(text: string): SecretHit[] {
  const words = text.trim().split(/\s+/);
  if (![12, 15, 18, 21, 24].includes(words.length) || !words.every((w) => /^[a-z]{3,8}$/.test(w))) return [];
  const start = text.indexOf(words[0]);
  return [{ klasse: "sicher", art: "wiederherstellungscode", start, ende: text.trimEnd().length }];
}

function longDigitHits(text: string, max: number): SecretHit[] {
  const re = new RegExp(`\\d(?:${SEP}\\d){${max},}`, "g");
  return [...text.matchAll(re)].map((m) => ({ klasse: "verdacht" as const, art: "lange-ziffernfolge" as const, start: m.index!, ende: m.index! + m[0].length }));
}

/** All hits, sorted by position; overlapping hits keep the stronger one. */
export function detectSecrets(text: string | null | undefined, options: DetectOptions = {}): SecretHit[] {
  if (!text || !text.trim()) return [];
  const iban = ibanHits(text);
  const all = [...iban, ...cardHits(text, iban), ...keywordHits(text), ...genericCodeHits(text), ...seedHit(text)];
  if (options.maxDigitsInRow !== undefined) all.push(...longDigitHits(text, options.maxDigitsInRow + 1));
  all.sort((a, b) => a.start - b.start || (a.klasse === "sicher" ? -1 : 1));
  const kept: SecretHit[] = [];
  for (const h of all) {
    const overlap = kept.find((k) => h.start < k.ende && h.ende > k.start);
    if (!overlap) kept.push(h);
    else if (overlap.klasse === "verdacht" && h.klasse === "sicher") kept.splice(kept.indexOf(overlap), 1, h);
  }
  return kept;
}

export function hasSicher(text: string | null | undefined, options?: DetectOptions): boolean {
  return detectSecrets(text, options).some((h) => h.klasse === "sicher");
}

/** For outputs: every hit (sicher or verdacht) is withheld. */
export function looksSecret(text: string | null | undefined, options?: DetectOptions): boolean {
  return detectSecrets(text, options).length > 0;
}

export const SECRET_WITHHELD = "Nicht ausgegeben: Der Text sieht nach Zugangsdaten oder einer Kontonummer aus. Bitte in Wasiyya prüfen.";

/** For outputs: the trimmed text, the withheld notice, or null when empty. */
export function printSafe(text: string | null | undefined, options?: DetectOptions): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  return looksSecret(t, options) ? SECRET_WITHHELD : t;
}

/** The text with every "sicher" hit replaced by "[entfernt]" (offered to the person, never done silently). */
export function removeSicher(text: string): string {
  const hits = detectSecrets(text).filter((h) => h.klasse === "sicher");
  let out = text;
  for (const h of [...hits].sort((a, b) => b.start - a.start)) out = `${out.slice(0, h.start)}[entfernt]${out.slice(h.ende)}`;
  return out;
}

/** Names of the kinds found, for messages (never the value). */
export function hitLabels(hits: readonly SecretHit[]): string {
  return [...new Set(hits.map((h) => ART_LABELS[h.art]))].join(", ");
}

export const BLOCKED_MESSAGE = "Nicht gespeichert – bitte die Nummer oder den Code entfernen.";
export const WARN_MESSAGE = "Gespeichert. Sieht nach einer Nummer oder einem Code aus und wird deshalb nicht gedruckt.";

/** Compatibility for older callers of this module. */
export function assessSecret(text: string | null | undefined): { level: "none" | "warn" | "block"; message?: string; hits: SecretHit[] } {
  const hits = detectSecrets(text);
  if (!hits.length) return { level: "none", hits };
  const sicher = hits.filter((h) => h.klasse === "sicher");
  if (sicher.length) return { level: "block", message: `Erkannt: ${hitLabels(sicher)}.`, hits };
  return { level: "warn", message: `Erkannt: ${hitLabels(hits)}.`, hits };
}
