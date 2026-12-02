/**
 * THE single rule set for secrets in free texts (owner order 01.12.2026; Fable R2–R5, N19–N21 and
 * S1, S2, S5, S6 of review 4). Forms, server APIs and every output use only this module;
 * secret-like.ts is an adapter. No imports: scripts/secret-inventory-dryrun.mjs loads it with Node's
 * type stripping.
 *
 * Result per hit: class ("sicher" = high confidence, "verdacht" = looks similar), kind and position
 * (start/end in the original text). The matched value is never returned, logged or put into messages.
 *
 * - sicher: IBAN with a valid check sum (SWIFT length table), card number with 13–19 digits and a valid
 *   Luhn sum, PIN/PUK/CVV/Geheimzahl/PIN-Code/Zahlencode/Entsperrcode … with a value, TAN written
 *   "TAN", with ":" or with 6+ digits, password words (also PW:/Pwd:, Turkish, French, Arabic) with a
 *   value, access, recovery or seed codes, recovery phrases.
 * - verdacht: IBAN form with a wrong check sum or an unknown country, the beginning of an IBAN, card
 *   form with a wrong Luhn sum, a Luhn-valid 12-digit number, a Luhn-valid number after a reference or
 *   phone word (never fully exempt), "Kombination"/"Zahlenschloss"/"…code" with digits, runs of more
 *   than 19 digits, and (only where asked for) long runs of digits in reference fields.
 * - Not flagged: phone numbers (+, leading 0, "Tel"), postcodes, amounts, dates, references without a
 *   valid check sum, Qurʾān verses, "Zip-Code", "QR-Code", "Tan" as a name.
 *
 * Normalisation before every check keeps the length, so positions stay valid in the original text:
 * Arabic-Indic, Persian and full-width digits → 0–9, full-width letters and signs → ASCII.
 * Separators inside a number: whitespace, . / - _ , · • and dashes (up to three in a row).
 *
 * Runtime (Fable S1): linear in the length of the text. No pattern searches the rest of the text per
 * hit; every value after a keyword is read with a fixed upper bound; overlaps are resolved in one pass
 * over the sorted hits. Size limits of the server: lib/server/secret-write-check.ts.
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

const SEP_CLASS = "[\\s./\\-_,·•‐‑‒–—―]";
const SEP_ONE = new RegExp(`^${SEP_CLASS}$`, "u");

/** First code unit ("0") of the decimal digit blocks of the Basic Multilingual Plane. */
const DIGIT_ZEROS = [
  0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20,
  0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0,
  0xa9f0, 0xaa50, 0xabf0, 0xff10,
];
/** Format characters (Fable N29): zero width, soft hyphen, direction marks; they count as a separator. */
const isFormatChar = (c: number) =>
  c === 0x00ad || c === 0x061c || c === 0x180e || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069) || c === 0xfeff;

/**
 * Same-length normalisation (UTF-16 code units): digits of other scripts (Arabic-Indic, Persian,
 * Devanagari, Bengali …) and full-width forms to ASCII, format characters to a space.
 */
export function normalizeForCheck(text: string): string {
  let changed = false;
  const out = new Array<string>(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    let r: string | null = null;
    if (c >= 0x0660) {
      for (const zero of DIGIT_ZEROS) {
        if (c >= zero && c <= zero + 9) {
          r = String(c - zero);
          break;
        }
      }
    }
    if (r !== null) {
      // digit of another script
    } else if (c >= 0xff01 && c <= 0xff5e) r = String.fromCharCode(c - 0xff01 + 0x21);
    else if (c === 0x3000 || isFormatChar(c)) r = " ";
    if (r !== null) changed = true;
    out[i] = r ?? text[i];
  }
  return changed ? out.join("") : text;
}

/** IBAN lengths per country (SWIFT IBAN registry, plus countries with published national IBANs). */
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AO: 25, AT: 20, AZ: 28, BA: 20, BE: 16, BF: 28, BG: 22, BH: 22, BI: 27, BJ: 28, BR: 29, BY: 28, CF: 27,
  CG: 27, CH: 21, CI: 28, CM: 27, CR: 22, CV: 25, CY: 28, CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, DZ: 26, EE: 20, EG: 29, ES: 24,
  FI: 18, FK: 18, FO: 18, FR: 27, GA: 27, GB: 22, GE: 22, GI: 23, GL: 18, GQ: 27, GR: 27, GT: 28, GW: 25, HN: 28, HR: 21, HU: 28,
  IE: 22, IL: 23, IQ: 23, IR: 26, IS: 26, IT: 27, JO: 30, KM: 27, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21,
  LY: 25, MA: 28, MC: 27, MD: 24, ME: 22, MG: 27, MK: 19, ML: 28, MN: 20, MR: 27, MT: 31, MU: 30, MZ: 25, NE: 28, NI: 28, NL: 18,
  NO: 15, OM: 23, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24,
  SM: 27, SN: 28, SO: 23, ST: 25, SV: 28, TD: 27, TG: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
};

function mod97(iban: string): boolean {
  let remainder = 0;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  for (let i = 0; i < rearranged.length; i++) {
    const ch = rearranged[i];
    const code = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (let j = 0; j < code.length; j++) remainder = (remainder * 10 + (code.charCodeAt(j) - 48)) % 97;
  }
  return remainder === 1;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

/** End position after `count` characters that are no separator, from `from` (bounded by the text). */
function endAfter(text: string, from: number, count: number): number {
  let seen = 0;
  for (let i = from; i < text.length; i++) {
    if (SEP_ONE.test(text[i])) continue;
    if (++seen === count) return i + 1;
  }
  return text.length;
}

const isLetter = (ch: string | undefined) => ch !== undefined && /\p{L}/u.test(ch);

/** Does the text just before `pos` end with this pattern, as a whole word? (reads at most 48 characters) */
function endsWithWord(text: string, pos: number, re: RegExp): boolean {
  const from = Math.max(0, pos - 48);
  const m = re.exec(text.slice(from, pos));
  if (!m) return false;
  return !isLetter(text[from + m.index - 1]);
}

// ---------------------------------------------------------------------------------------------
// IBAN

// "IBANDE89…" without a separator counts too (Fable N29).
const IBAN_RE = new RegExp(`(?<![\\p{L}\\d])(IBAN|iban)?([A-Za-z]{2})${SEP_CLASS}{0,6}(\\d)${SEP_CLASS}{0,6}(\\d)((?:${SEP_CLASS}{0,6}[A-Za-z0-9]){8,36})`, "gu");
const SEP_GLOBAL = new RegExp(SEP_CLASS, "gu");

function ibanHits(text: string, hits: SecretHit[]) {
  IBAN_RE.lastIndex = 0;
  for (const m of text.matchAll(IBAN_RE)) {
    const prefix = m[1]?.length ?? 0;
    const country = m[2].toUpperCase();
    const c = m[0].slice(prefix).replace(SEP_GLOBAL, "").toUpperCase();
    const length = IBAN_LENGTHS[country];
    const candidate = c.slice(0, length ?? 34);
    const bban = candidate.slice(4);
    const digits = bban.replace(/\D/g, "").length;
    // Words after a short number ("AZ12 3456 beim Amtsgericht") are no IBAN: the account part is mostly digits.
    if (digits < Math.min(8, bban.length) || bban.length - digits > 8) continue;
    const start = m.index! + prefix;
    if (length && candidate.length === length && /^[A-Z0-9]+$/.test(candidate)) {
      hits.push({ klasse: mod97(candidate) ? "sicher" : "verdacht", art: "iban", start, ende: endAfter(text, start, length) });
    } else if (length && candidate.length >= 12) {
      // The beginning of an IBAN (country, check digits, 8+ digits): suspicious, never harmless.
      hits.push({ klasse: "verdacht", art: "iban", start, ende: endAfter(text, start, candidate.length) });
    } else if (!length && m[2] === country && candidate.length >= 15 && digits >= 11) {
      // Country not in the table, written like an IBAN (capital letters, mostly digits): suspicious.
      hits.push({ klasse: "verdacht", art: "iban", start, ende: endAfter(text, start, candidate.length) });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Runs of digits: card numbers, long numbers

/** Phone words right before a number (whole words, Fable S2). */
const PHONE_BEFORE = /(?:tel|telefon|fon|fax|mobil|handy|whatsapp|ruf|rufnummer|telefonnummer|handynummer)\.?\s*(?:nr\.?|nummer)?\s*[:.]?\s*\+?\s*\(?$/iu;
/** Reference words right before a number (whole words). */
const REFERENCE_BEFORE =
  /(?:isbn|issn|az|aktenzeichen|gz|geschäftszeichen|ref|referenz|rechnung|rechnungsnummer|rechnungsnr|kundennummer|kundennr|vertragsnummer|vertragsnr|versicherungsnummer|versicherungsnr|versicherungsschein|policennummer|mitgliedsnummer|auftragsnummer|steuer-?id|steuernummer|ust-?id|plz|sterbeurkunde|urkunde|registernummer|grundbuch)\.?\s*(?:nr\.?|nummer)?\s*[:.]?\s*$/iu;
/** An amount or count right after the number (whole words). */
const AMOUNT_AFTER = /^\s*(?:€|%|m²|(?:euro|eur|stück|stk|mal|jahre|tage|kg|km|qm)(?!\p{L}))/iu;
/** Map coordinates such as "41.0082 28.9784". */
const COORDINATES = /^-?\d{1,3}\.\d{4,8}[\s,]{1,3}-?\d{1,3}\.\d{4,8}$/;
/** A date inside a run of digits; it is taken out of the run (Fable U1), the rest is checked. */
const DATE_IN_RUN = /(?<!\d)\d{1,2}\.\d{1,2}\.\d{2,4}(?!\d)/g;
const DIGIT_RUN = new RegExp(`\\d(?:${SEP_CLASS}{0,6}\\d)*`, "gu");
/** Group lengths of card numbers written in groups (Visa/Mastercard/Maestro, Amex, Diners). */
const CARD_GROUPS = [[4, 4, 4, 4, 3], [4, 4, 4, 4], [4, 6, 5], [4, 6, 4]];

interface Group {
  digits: string;
  start: number;
  ende: number;
}

function groupsOf(run: string, offset: number): Group[] {
  const groups: Group[] = [];
  for (const g of run.matchAll(/\d+/g)) groups.push({ digits: g[0], start: offset + g.index!, ende: offset + g.index! + g[0].length });
  return groups;
}

const sameDigit = (d: string) => /^(\d)\1+$/.test(d);

function digitRunHits(text: string, hits: SecretHit[], options: DetectOptions) {
  DIGIT_RUN.lastIndex = 0;
  for (const m of text.matchAll(DIGIT_RUN)) {
    const run = m[0];
    const start = m.index!;
    const ende = start + run.length;
    if (options.maxDigitsInRow !== undefined) {
      // Reference fields: digits joined by space, dot, dash or slash count as one number (as before).
      let longest = 0;
      for (const piece of run.split(/[^\d ./-]+/)) longest = Math.max(longest, piece.replace(/\D/g, "").length);
      if (longest > options.maxDigitsInRow) hits.push({ klasse: "verdacht", art: "lange-ziffernfolge", start, ende });
    }
    // Dates are taken out of the run; every part between them is checked on its own (Fable U1).
    let from = 0;
    for (const d of run.matchAll(DATE_IN_RUN)) {
      checkRun(text, run.slice(from, d.index), start + from, hits);
      from = d.index! + d[0].length;
    }
    checkRun(text, from ? run.slice(from) : run, start + from, hits);
  }
}

/** A card number written in groups (or in one block) inside a longer run: its position, or null. */
function cardWindow(groups: Group[]): { start: number; ende: number } | null {
  for (let i = 0; i < groups.length; i++) {
    const candidates: Group[][] = groups[i].digits.length >= 13 && groups[i].digits.length <= 19 ? [[groups[i]]] : [];
    for (const pattern of CARD_GROUPS) {
      if (i + pattern.length > groups.length) continue;
      const window = groups.slice(i, i + pattern.length);
      if (window.every((g, k) => g.digits.length === pattern[k])) candidates.push(window);
    }
    for (const window of candidates) {
      const digits = window.map((g) => g.digits).join("");
      if (!sameDigit(digits) && luhn(digits)) return { start: window[0].start, ende: window[window.length - 1].ende };
    }
  }
  return null;
}

/** One run of digits (without dates): card number, long number. */
function checkRun(text: string, raw: string, offset: number, hits: SecretHit[]) {
  {
    const lead = raw.search(/\d/);
    if (lead < 0) return;
    const run = raw.slice(lead, raw.search(/\d[^\d]*$/) + 1);
    const start = offset + lead;
    const ende = start + run.length;
    const groups = groupsOf(run, start);
    let total = 0;
    for (const g of groups) total += g.digits.length;
    if (total < 12) return;
    if (groups.every((g) => /^(19|20)\d\d$/.test(g.digits))) return; // a list of years
    // Glued to a word ("Nr4111…", "VISA4111…"): a valid card check sum is suspicious; IBANs are found above.
    const glued = isLetter(text[start - 1]);
    const plus = /\+\s*\(?$/.test(text.slice(Math.max(0, start - 3), start));
    const phone = plus || run[0] === "0" || endsWithWord(text, start, PHONE_BEFORE);
    const reference = endsWithWord(text, start, REFERENCE_BEFORE) || AMOUNT_AFTER.test(text.slice(ende, ende + 12));

    if (total <= 19) {
      const digits = groups.map((g) => g.digits).join("");
      const valid = !sameDigit(digits) && luhn(digits);
      if (glued) {
        const window = valid && total >= 15 ? { start, ende } : cardWindow(groups);
        if (window) hits.push({ klasse: "verdacht", art: "karte", start: window.start, ende: window.ende });
      } else if (phone) {
        // A phone number has at most 15 digits with the country code ("+"), fewer without: a Luhn-valid
        // number beyond that stays suspicious (Fable U1: "Tel 3782 822463 10005").
        if (valid && total >= (plus ? 16 : 15) && digits[0] !== "0") hits.push({ klasse: "verdacht", art: "karte", start, ende });
      } else if (reference) {
        // Never fully exempt (Fable S2): a valid card check sum after a reference word is suspicious.
        if (valid && total >= 13) hits.push({ klasse: "verdacht", art: "karte", start, ende });
      } else if (total >= 13) {
        hits.push({ klasse: valid ? "sicher" : "verdacht", art: "karte", start, ende });
      } else if (!COORDINATES.test(run)) {
        // 12 digits: no card number, but suspicious without a reference word (as before, 5ab975f).
        hits.push({ klasse: "verdacht", art: valid ? "karte" : "lange-ziffernfolge", start, ende });
      }
      return;
    }

    // More than 19 digits: look for a card number written in groups (or in one block) inside the run.
    const window = cardWindow(groups);
    if (window) hits.push({ klasse: phone || reference || glued ? "verdacht" : "sicher", art: "karte", start: window.start, ende: window.ende });
    const found = window !== null;
    if (!found && !phone && !reference && !glued && groups.some((g) => g.digits.length >= 4)) {
      hits.push({ klasse: "verdacht", art: "lange-ziffernfolge", start, ende });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Keywords

type Rule = { art: SecretArt; kind: "digits" | "value" | "suspicious-digits"; strict?: boolean };

const PIN: Rule = { art: "pin", kind: "digits" };
const PASSWORD: Rule = { art: "passwort", kind: "value" };
const ACCESS: Rule = { art: "zugangscode", kind: "value" };
const RECOVERY: Rule = { art: "wiederherstellungscode", kind: "value" };

/** Keyword → rule. Written with "-" or " " where both spellings are common; matched with letter boundaries. */
const KEYWORDS: [string, Rule][] = [
  ["pin", PIN],
  ["pin-nummer", PIN],
  ["pin-nr", PIN],
  ["pin-code", PIN],
  ["geheimzahl", PIN],
  ["geheimnummer", PIN],
  ["puk", PIN],
  ["cvv", PIN],
  ["cvv2", PIN],
  ["cvc", PIN],
  ["cvc2", PIN],
  ["kartenprüfnummer", PIN],
  ["zahlencode", PIN],
  ["entsperrcode", PIN],
  ["entsperr-pin", PIN],
  ["handycode", PIN],
  ["sperrcode", PIN],
  ["tan", { art: "tan", kind: "digits", strict: true }],
  ["kombination", { art: "pin", kind: "suspicious-digits" }],
  ["zahlenkombination", { art: "pin", kind: "suspicious-digits" }],
  ["zahlenschloss", { art: "pin", kind: "suspicious-digits" }],
  ["passwort", PASSWORD],
  ["password", PASSWORD],
  ["passwd", PASSWORD],
  ["kennwort", PASSWORD],
  ["passcode", PASSWORD],
  ["passphrase", PASSWORD],
  ["master-passwort", PASSWORD],
  ["master-password", PASSWORD],
  ["pw", { art: "passwort", kind: "value", strict: true }],
  ["pwd", { art: "passwort", kind: "value", strict: true }],
  ["şifre", PASSWORD],
  ["sifre", PASSWORD],
  ["şifresi", PASSWORD],
  ["parola", PASSWORD],
  ["parolası", PASSWORD],
  ["mot de passe", PASSWORD],
  ["mdp", { art: "passwort", kind: "value", strict: true }],
  ["code secret", PIN],
  ["contraseña", PASSWORD],
  ["كلمة السر", PASSWORD],
  ["كلمة المرور", PASSWORD],
  ["الرقم السري", PIN],
  ["zugangscode", ACCESS],
  ["zugangsdaten", ACCESS],
  ["login-code", ACCESS],
  ["sicherheitscode", ACCESS],
  ["wiederherstellungscode", RECOVERY],
  ["wiederherstellungsschlüssel", RECOVERY],
  ["wiederherstellungsphrase", RECOVERY],
  ["recovery-code", RECOVERY],
  ["recovery-key", RECOVERY],
  ["recovery-phrase", RECOVERY],
  ["seed", RECOVERY],
  ["seed-phrase", RECOVERY],
];

const keyOf = (s: string) => s.toLowerCase().replace(/[-\s]+/g, "");
const RULES = new Map(KEYWORDS.map(([k, r]) => [keyOf(k), r]));
const KEYWORD_RE = new RegExp(
  `(?<![\\p{L}_])(${[...KEYWORDS.map(([k]) => k)]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[-\s]/g, "[-\\s]{0,2}"))
    .join("|")})(?![\\p{L}_]|-\\p{L}+(?:[^\\p{L}\\d]|$))`,
  "giu",
);

/** "…code" or "Code" with 3+ digits ("Tresor-Code 887766", "Code 123"): suspicious. Not zip, QR, post … codes. */
const GENERIC_CODE_RE = /(?<![\p{L}\d])(\p{L}*-?code)(?!\p{L})/giu;
const NOT_A_SECRET_CODE = /^(?:zip|qr|post|plz|bar|promo|gutschein|rabatt|aktions|ean|iso|farb|html|quell|source|status|fehler|area|country|länder|laender|swift|bic|bank|vorwahl|dress|morse|hs|zoll)/i;

/** Words that introduce a place or a hint, not a value ("Passwort: im Passwort-Manager"). */
const HINT_WORDS = /^(?:im|in|beim|bei|liegt|steht|ist|sind|hat|weiß|kennt|bitte|siehe|auf|unter|vom|von|der|die|das|den|dem|ein|eine|meine?[mnrs]?|nicht|kein|keine|notfall\S*|tresor|umschlag|ordner|safe|manager|-|wird|wurde|habe|haben)$/i;

/** Upper bounds for reading after a keyword (Fable S1). */
const LOOK_AHEAD = 200;
// "PIN - 4711", "PIN-4711" (Fable U1), "PIN (4711)", "PIN \"4711\"", "PIN No. 4711", "PIN, 4711",
// "PIN: - 4711", "Passwort - Sonne123" (Fable N33): dashes, a comma, an opening bracket or quote
// before the value are separators.
// Fable N37: "PIN; 4711", "PIN → 4711", "PIN ist die 4711", "Kennwort-Sonne123" (a hyphen word with a digit).
const LEAD = /^\.?\s*(?:(?:ist|lautet|nr\.?|no\.?|nummer|is|est)(?:\s+(?:die|der|das|meine?))?\s*)?(?:([:=])(?!>)\s*)?(?:(?:->|=>|→|[-‐‑–—,;])\s*)?["'„“”‚‘’«»‹›(\[]?\s*/iu;
/** Fable N36: a year or a count followed by a word is no value ("PIN, 2019 geändert", "Passwort - 12 Zeichen lang"). */
const NOT_A_VALUE_AFTER = /^\s+(?:\p{Ll}|Zeichen|Stellen|Ziffern|Buchstaben|Jahre?n?|Mal)/u;
const YEAR_OR_COUNT = /^(?:(?:19|20)\d\d|\d{1,2})$/;
const DIGITS_VALUE = new RegExp(`^\\d(?:${SEP_CLASS}{0,4}\\d){2,24}`, "u");

function keywordHits(text: string, hits: SecretHit[]) {
  KEYWORD_RE.lastIndex = 0;
  for (const m of text.matchAll(KEYWORD_RE)) {
    const rule = RULES.get(keyOf(m[1]));
    if (!rule) continue;
    const start = m.index!;
    const afterStart = start + m[0].length;
    const after = text.slice(afterStart, afterStart + LOOK_AHEAD);
    const lead = after.match(LEAD)!;
    const hasColon = Boolean(lead[1]);
    const rest = after.slice(lead[0].length);
    const valueStart = afterStart + lead[0].length;
    if (rule.kind !== "value") {
      const digits = rest.match(DIGITS_VALUE);
      if (!digits) {
        // PIN/TAN may also be alphanumeric after ":" ("PIN: a1b2").
        if (rule.kind === "digits" && hasColon) {
          const token = rest.match(/^\S{4,40}/);
          if (token && /\d/.test(token[0]) && !HINT_WORDS.test(token[0])) hits.push({ klasse: "sicher", art: rule.art, start, ende: valueStart + token[0].length });
        }
        continue;
      }
      if (AMOUNT_AFTER.test(rest.slice(digits[0].length, digits[0].length + 12))) continue; // "Pin 300 Euro"
      if (YEAR_OR_COUNT.test(digits[0]) && NOT_A_VALUE_AFTER.test(rest.slice(digits[0].length, digits[0].length + 20))) continue;
      const count = digits[0].replace(/\D/g, "").length;
      // "Tan" is also a first name ("Mein Sohn Tan 2001 geboren"): only "TAN", "TAN:"/"tan:" or 6+ digits.
      if (rule.strict && !hasColon && m[1] !== m[1].toUpperCase() && count < 6) continue;
      hits.push({ klasse: rule.kind === "suspicious-digits" ? "verdacht" : "sicher", art: rule.art, start, ende: valueStart + digits[0].length });
      continue;
    }
    if (rule.strict && !hasColon) continue; // "PW", "Pwd", "mdp" only with ":" or "="
    // Digits with separators ("Passwort: 4 7 1 1") are a value too.
    const spaced = rest.match(DIGITS_VALUE);
    if (spaced && /\s/.test(spaced[0])) {
      hits.push({ klasse: "sicher", art: rule.art, start, ende: valueStart + spaced[0].length });
      continue;
    }
    const token = rest.match(/^\S{2,80}/);
    if (!token) continue;
    const value = token[0].replace(/[.,;!?)\]"'“”‘’«»]+$/, "");
    if (YEAR_OR_COUNT.test(value) && NOT_A_VALUE_AFTER.test(rest.slice(token[0].length, token[0].length + 20))) continue;
    // Two characters only with a digit ("Master-Passwort: x9").
    if (value.length < 2 || (value.length === 2 && !/\d/.test(value)) || HINT_WORDS.test(value)) continue;
    const strong = /\d/.test(value) || /[^\p{L}\-]/u.test(value);
    const alone = /^\s*(?:$|[,;.\n])/.test(rest.slice(token[0].length, token[0].length + 4));
    // A value with a digit or symbol, or after ":"/"=" a single word that stands alone ("Kennwort = geheim").
    if (strong || (hasColon && alone)) hits.push({ klasse: "sicher", art: rule.art, start, ende: valueStart + token[0].length });
  }

  GENERIC_CODE_RE.lastIndex = 0;
  for (const m of text.matchAll(GENERIC_CODE_RE)) {
    const word = m[1].toLowerCase();
    if (RULES.has(keyOf(word)) || NOT_A_SECRET_CODE.test(word)) continue;
    const start = m.index!;
    const after = text.slice(start + m[0].length, start + m[0].length + 60);
    const lead = after.match(LEAD)!;
    const digits = after.slice(lead[0].length).match(DIGITS_VALUE);
    if (digits) hits.push({ klasse: "verdacht", art: "pin", start, ende: start + m[0].length + lead[0].length + digits[0].length });
  }
}

/** 12/15/18/21/24 short lowercase words and nothing else: a recovery phrase. */
function seedHit(text: string, hits: SecretHit[]) {
  if (text.length > 400) return;
  const words = text.trim().split(/\s+/);
  if (![12, 15, 18, 21, 24].includes(words.length) || !words.every((w) => /^[a-z]{3,8}$/.test(w))) return;
  hits.push({ klasse: "sicher", art: "wiederherstellungscode", start: text.indexOf(words[0]), ende: text.trimEnd().length });
}

/** One pass over the hits sorted by position: no overlaps, a "sicher" hit wins over a "verdacht" hit. */
function resolve(all: SecretHit[]): SecretHit[] {
  all.sort((a, b) => a.start - b.start || (a.klasse === b.klasse ? b.ende - a.ende : a.klasse === "sicher" ? -1 : 1));
  const kept: SecretHit[] = [];
  for (const hit of all) {
    const last = kept[kept.length - 1];
    if (!last || hit.start >= last.ende) {
      kept.push({ ...hit });
    } else if (hit.klasse === last.klasse) {
      last.ende = Math.max(last.ende, hit.ende);
    } else if (last.klasse === "sicher") {
      if (hit.ende > last.ende) kept.push({ ...hit, start: last.ende });
    } else {
      // A "sicher" hit inside or after the start of a "verdacht" hit: split the suspicious part.
      const tail = last.ende > hit.ende ? { ...last, start: hit.ende } : null;
      if (hit.start > last.start) last.ende = hit.start;
      else kept.pop();
      kept.push({ ...hit });
      if (tail) kept.push(tail);
    }
  }
  return kept;
}

/** All hits, sorted by position, without overlaps. Linear in the length of the text. */
export function detectSecrets(text: string | null | undefined, options: DetectOptions = {}): SecretHit[] {
  if (!text || !/[\p{L}\p{N}]/u.test(text)) return [];
  const t = normalizeForCheck(text);
  const hits: SecretHit[] = [];
  ibanHits(t, hits);
  digitRunHits(t, hits, options);
  keywordHits(t, hits);
  seedHit(t, hits);
  return hits.length > 1 ? resolve(hits) : hits;
}

export function hasSicher(text: string | null | undefined, options?: DetectOptions): boolean {
  return detectSecrets(text, options).some((h) => h.klasse === "sicher");
}

/** For outputs: every hit (sicher or verdacht) counts. */
export function looksSecret(text: string | null | undefined, options?: DetectOptions): boolean {
  return detectSecrets(text, options).length > 0;
}

export const SECRET_WITHHELD = "Nicht ausgegeben: Der Text sieht nach Zugangsdaten oder einer Kontonummer aus. Bitte in Wasiyya prüfen.";
/** Fable S6: in outputs a suspicious part is replaced, the rest of the text stays readable. */
export const PART_WITHHELD = "[nicht ausgegeben]";

/**
 * For outputs, without trimming: a "sicher" hit withholds the whole text (a password may run on past
 * the hit), a "verdacht" hit only its own part.
 */
export function outputSafe(text: string, options?: DetectOptions): string {
  const hits = detectSecrets(text, options);
  if (!hits.length) return text;
  if (hits.some((h) => h.klasse === "sicher")) return SECRET_WITHHELD;
  let out = text;
  for (let i = hits.length - 1; i >= 0; i--) out = `${out.slice(0, hits[i].start)}${PART_WITHHELD}${out.slice(hits[i].ende)}`;
  return out;
}

/** For outputs: the trimmed and checked text (see outputSafe), or null when empty. */
export function printSafe(text: string | null | undefined, options?: DetectOptions): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  return outputSafe(t, options);
}

/** The text with every "sicher" hit replaced by "[entfernt]" (offered to the person, never done silently). */
export function removeSicher(text: string): string {
  const hits = detectSecrets(text).filter((h) => h.klasse === "sicher");
  let out = text;
  for (let i = hits.length - 1; i >= 0; i--) out = `${out.slice(0, hits[i].start)}[entfernt]${out.slice(hits[i].ende)}`;
  return out;
}

/**
 * Fable V1: a refused text whose "sicher" hit begins inside the stored text (the beginning of a number
 * was saved before, e.g. on leaving the field). The stored text without exactly that beginning: the
 * part of the stored text from the start of the hit that matches the refused text, if it holds a
 * digit. An old stored secret (a "sicher" hit in the stored text) is left as it is.
 */
export function withoutStartedSecret(stored: string, text: string): string {
  if (!stored) return stored;
  let common = 0;
  while (common < stored.length && common < text.length && stored[common] === text[common]) common++;
  const old = detectSecrets(stored).filter((h) => h.klasse === "sicher");
  const cuts: [number, number][] = [];
  for (const h of detectSecrets(text)) {
    if (h.klasse !== "sicher" || h.start >= stored.length || h.start > common) continue;
    let k = 0;
    while (h.start + k < stored.length && h.start + k < h.ende && stored[h.start + k] === text[h.start + k]) k++;
    const end = h.start + k;
    if (!/\d/.test(stored.slice(h.start, end))) continue;
    if (old.some((o) => o.start < end && o.ende > h.start)) continue;
    cuts.push([h.start, end]);
  }
  let out = stored;
  for (let i = cuts.length - 1; i >= 0; i--) out = out.slice(0, cuts[i][0]) + out.slice(cuts[i][1]);
  return out;
}

/** Names of the kinds found, for messages (never the value). */
export function hitLabels(hits: readonly SecretHit[]): string {
  return [...new Set(hits.map((h) => ART_LABELS[h.art]))].join(", ");
}

export const BLOCKED_MESSAGE = "Nicht gespeichert – bitte die Nummer oder den Code entfernen.";
export const WARN_MESSAGE = "Gespeichert. Sieht nach einer Nummer oder einem Code aus und wird deshalb nicht gedruckt.";

/** Form view of the check. */
export function assessSecret(text: string | null | undefined): { level: "none" | "warn" | "block"; message?: string; hits: SecretHit[] } {
  const hits = detectSecrets(text);
  if (!hits.length) return { level: "none", hits };
  const sicher = hits.filter((h) => h.klasse === "sicher");
  if (sicher.length) return { level: "block", message: `Erkannt: ${hitLabels(sicher)}.`, hits };
  return { level: "warn", message: `Erkannt: ${hitLabels(hits)}.`, hits };
}
