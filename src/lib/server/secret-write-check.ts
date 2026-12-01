import { NextResponse } from "next/server";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { detectSecrets, type SecretArt } from "@/lib/validation/secret-guard";
import { isDateValue, SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";
import { collectTexts as texts } from "@/lib/validation/secret-scan";
import { MAX_FOLDER_BODY_BYTES } from "@/lib/server/folder-access";

/**
 * Owner order 01.12.2026: the server refuses new texts with a "sicher" secret (IBAN, card number,
 * PIN/TAN, password, access or recovery code) in every section with texts (Fable S7), whatever the
 * client does (autosave, whole form, import, direct API call). Texts that are already stored are not
 * refused (no data loss for old entries; they are withheld in every output). The answer names the
 * field path and the kind, never the value; nothing is logged.
 *
 * Runtime (Fable S1): the route calls this after the size checks and only for the sections that are
 * really stored (N25). Every text is checked at most once and the check is linear (secret-guard.ts).
 * A single new text longer than MAX_TEXT_CHARS is refused unchecked, and so is a write with more than
 * MAX_CHECKED_CHARS of new text. Both limits equal the folder limit: a long family letter is a normal
 * text, and accounts that stored more before the limit existed keep editing (as the folder limit
 * allows); only such an already long text may stay longer.
 *
 * Also checked (Fable N24): object keys and whole numbers with 12+ digits (e.g. a debt amount that is
 * a card number). Not possible: a value split over several fields ("PIN" in one, "4711" in the next).
 * That is a deliberate bypass, not a slip; outputs check each field for itself.
 */
export { SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";

export interface SecretWriteFinding {
  path: string;
  art: SecretArt;
}

export interface TooLongFinding {
  path: string;
}

/** Characters of one new text and of all new texts of one write that the server checks at most. */
export const MAX_TEXT_CHARS = MAX_FOLDER_BODY_BYTES;
export const MAX_CHECKED_CHARS = MAX_FOLDER_BODY_BYTES;

function storedTexts(existing: Partial<AmanahOrdnerData> | null): { texts: Set<string>; longPaths: Set<string> } {
  const stored = { texts: new Set<string>(), longPaths: new Set<string>() };
  for (const section of SECRET_CHECKED_SECTIONS) {
    for (const t of texts(existing?.[section], section)) {
      stored.texts.add(t.text);
      if (t.text.length > MAX_TEXT_CHARS) stored.longPaths.add(t.path);
    }
  }
  return stored;
}

export interface SecretWriteResult {
  secrets: SecretWriteFinding[];
  tooLong: TooLongFinding[];
  /** Fable N28: new values of date fields that are no date. */
  invalidDates: TooLongFinding[];
  tooMuch: boolean;
}

/** Fable N30: an answer names at most this many places, plus the total. */
export const MAX_FINDINGS_IN_ANSWER = 50;

/**
 * New texts with a "sicher" hit, new texts that are too long, and whether the new text is too much.
 * The stored folder is loaded only when needed (a hit, a long text, a lot of text) and only once.
 */
export async function checkSecretWrite(
  incoming: Partial<AmanahOrdnerData>,
  loadExisting: () => Promise<Partial<AmanahOrdnerData> | null>,
  detect: typeof detectSecrets = detectSecrets,
): Promise<SecretWriteResult> {
  const result: SecretWriteResult = { secrets: [], tooLong: [], invalidDates: [], tooMuch: false };
  const cache: { stored?: ReturnType<typeof storedTexts> } = {};
  const load = async () => (cache.stored ??= storedTexts(await loadExisting()));
  const known = async (text: string) => (await load()).texts.has(text);
  let checked = 0;
  let recounted = false;
  for (const section of SECRET_CHECKED_SECTIONS) {
    if (!(section in incoming)) continue;
    for (const { path, text, date } of texts(incoming[section], section)) {
      if (cache.stored?.texts.has(text)) continue;
      if (date) {
        if (!isDateValue(text) && !(await known(text))) result.invalidDates.push({ path });
        continue;
      }
      if (text.length > MAX_TEXT_CHARS) {
        if (await known(text)) continue;
        // Only a text that was already this long may stay this long; it is checked like any other.
        if (!(await load()).longPaths.has(path)) {
          result.tooLong.push({ path });
          continue;
        }
        const sicher = detect(text).filter((h) => h.klasse === "sicher");
        for (const hit of sicher) result.secrets.push({ path, art: hit.art });
        continue;
      }
      checked += text.length;
      if (checked > MAX_CHECKED_CHARS) {
        if (recounted) {
          result.tooMuch = true;
          return result;
        }
        // A lot of text: from here on only texts that are not stored count (old texts are not checked again).
        recounted = true;
        if (await known(text)) {
          checked = 0;
          continue;
        }
        checked = text.length;
      }
      const sicher = detect(text).filter((h) => h.klasse === "sicher");
      if (sicher.length && !(await known(text))) for (const hit of sicher) result.secrets.push({ path, art: hit.art });
    }
  }
  return result;
}

/** Synchronous form for callers that already hold the stored folder (tests, tools). */
export function newSecretFindings(incoming: Partial<AmanahOrdnerData>, existing: Partial<AmanahOrdnerData> | null): SecretWriteFinding[] {
  const stored = storedTexts(existing).texts;
  const findings: SecretWriteFinding[] = [];
  for (const section of SECRET_CHECKED_SECTIONS) {
    if (!(section in incoming)) continue;
    for (const { path, text, date } of texts(incoming[section], section)) {
      if (date || stored.has(text)) continue;
      for (const hit of detectSecrets(text)) if (hit.klasse === "sicher") findings.push({ path, art: hit.art });
    }
  }
  return findings;
}

export const SECRET_REJECTED_ERROR = "Nicht gespeichert: Ein Text sieht nach einer IBAN, Kartennummer, PIN oder einem Passwort aus. Bitte entferne die Nummer oder den Code.";
export const TEXT_TOO_LONG_ERROR = "Nicht gespeichert: Ein Text ist zu lang. Bitte kürze ihn.";
export const INVALID_DATE_ERROR = "Nicht gespeichert: Ein Datumsfeld enthält kein Datum.";

const answer = (error: string, code: string, findings: readonly object[], status: number) =>
  NextResponse.json({ error, code, findings: findings.slice(0, MAX_FINDINGS_IN_ANSWER), total: findings.length }, { status });

/** The refusal for a write, or null. */
export async function secretWriteRejected(
  incoming: Partial<AmanahOrdnerData>,
  loadExisting: () => Promise<Partial<AmanahOrdnerData> | null>,
): Promise<NextResponse | null> {
  const r = await checkSecretWrite(incoming, loadExisting);
  if (r.tooLong.length || r.tooMuch) return answer(TEXT_TOO_LONG_ERROR, "text_too_long", r.tooLong, 413);
  if (r.invalidDates.length) return answer(INVALID_DATE_ERROR, "invalid_date", r.invalidDates, 422);
  if (!r.secrets.length) return null;
  return answer(SECRET_REJECTED_ERROR, "secret_detected", r.secrets, 422);
}
