import type { AmanahOrdnerData } from "@/lib/domain/types";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { getNestedValue } from "@/lib/domain/validation";
import { DEBTS_APPEND_PATH, DIGITAL_LEGACY_APPEND_PATH, DIRECTIVE_LOCATION_PATH, DOCTOR_CONTACTS_APPEND_PATH, isAllowedFieldPath } from "./config";
import { upsertDocument } from "@/lib/vorsorge/documents";
import { directiveDocument, directiveStatus, hasDirectiveFor, medicalStructured, withDirectiveAnswer } from "@/lib/vorsorge/medical-wishes";
import { isSecretLike } from "@/lib/validation/secret-like";
import { hasSicher } from "@/lib/validation/secret-guard";
import { digitalEntryFromHint } from "@/lib/vorsorge/digital-legacy";
import { debtEntryFromHint } from "@/lib/vorsorge/estate";
import type { SuggestedUpdate } from "./types";

function setNestedValue(obj: AmanahOrdnerData, path: string, value: unknown): AmanahOrdnerData {
  const parts = path.split(".");
  if (parts.length === 2) {
    const [section, field] = parts;
    const sec = obj[section as keyof AmanahOrdnerData];
    if (sec && typeof sec === "object" && !Array.isArray(sec)) {
      return {
        ...obj,
        [section]: { ...(sec as object), [field]: value },
      } as AmanahOrdnerData;
    }
  }
  if (parts.length === 3) {
    const [section, nested, field] = parts;
    const sec = obj[section as keyof AmanahOrdnerData];
    if (sec && typeof sec === "object" && !Array.isArray(sec)) {
      const secObj = sec as unknown as Record<string, unknown>;
      const inner = secObj[nested];
      const updatedInner =
        inner && typeof inner === "object"
          ? { ...(inner as Record<string, unknown>), [field]: value }
          : { [field]: value };
      return {
        ...obj,
        [section]: { ...secObj, [nested]: updatedInner },
      } as AmanahOrdnerData;
    }
  }
  throw new Error(`Unsupported path: ${path}`);
}

/**
 * An answer that as a whole says there is no Patientenverfügung, or that the place is unknown, is not a place.
 * Fable K2-N3: only the whole answer counts, so real places such as "Im Schrank, nicht im Keller" or
 * "Beim Notar Dr. Keiner" are kept.
 */
const NO_DIRECTIVE = /^(?:(?:nein|ne|nö)[,.!]?\s*)?(?:(?:ich\s+)?(?:habe?|hab)\s+(?:ich\s+)?(?:noch\s+)?(?:keine?|nichts?)(?:\s+(?:patientenverfügung|verfügung))?|(?:noch\s+)?(?:keine?|nichts?)(?:\s+(?:patientenverfügung|verfügung|vorhanden|da))?|(?:gibt\s+es|gibt's|existiert)\s+(?:noch\s+)?(?:nicht|keine?)|(?:noch\s+)?nicht\s+vorhanden|(?:ich\s+)?wei(?:ß|ss)\s+(?:es\s+)?nicht|keine\s+ahnung|unbekannt|nein|ne|nö|k\.\s?a\.)(?:[,.]?\s*(?:habe?|hab)\s+ich\s+(?:noch\s+)?(?:nicht|keine?))?[\s.!]*$/iu;

export function applyConfirmedUpdates(
  data: AmanahOrdnerData,
  updates: SuggestedUpdate[],
  options?: { overwrite?: boolean }
): { data: AmanahOrdnerData; applied: string[]; rejected: string[] } {
  let result = { ...defaultAmanahData, ...data };
  const applied: string[] = [];
  const rejected: string[] = [];

  for (const update of updates) {
    if (!isAllowedFieldPath(update.fieldPath)) {
      rejected.push(update.fieldPath);
      continue;
    }

    if (update.fieldPath === DIGITAL_LEGACY_APPEND_PATH) {
      // Adds an entry; never writes into the power of attorney (D-26). Secret-like text is refused.
      const hint = typeof update.value === "string" ? update.value.trim() : "";
      if (!hint || isSecretLike(hint)) {
        rejected.push(`${update.fieldPath} (enthält möglicherweise Zugangsdaten oder ist leer — nicht übernommen)`);
        continue;
      }
      const existing = Array.isArray(result.digitalLegacy) ? result.digitalLegacy : [];
      if (!existing.some((d) => (d.provider?.name ?? d.description).trim() === hint)) {
        const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `digital-${Date.now()}`;
        result = { ...result, digitalLegacy: [...existing, digitalEntryFromHint(id, hint)] };
      }
      applied.push(update.fieldPath);
      continue;
    }

    if (update.fieldPath === DEBTS_APPEND_PATH) {
      // D-14: adds an entry "to be sorted" to the central list; never a Barzakh text. Secret-like text is refused.
      const hint = typeof update.value === "string" ? update.value.trim() : "";
      if (!hint || isSecretLike(hint)) {
        rejected.push(`${update.fieldPath} (enthält möglicherweise Zugangsdaten oder ist leer — nicht übernommen)`);
        continue;
      }
      const existing = Array.isArray(result.debtsAmanah) ? result.debtsAmanah : [];
      if (!existing.some((d) => d.description.trim() === hint)) {
        const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `debt-${Date.now()}`;
        result = { ...result, debtsAmanah: [...existing, debtEntryFromHint(id, hint)] };
      }
      applied.push(update.fieldPath);
      continue;
    }

    if (update.fieldPath === DIRECTIVE_LOCATION_PATH) {
      // Fable 8-M2: the place of the Patientenverfügung goes into the document list, never into an old field.
      const place = typeof update.value === "string" ? update.value.trim() : "";
      if (!place || hasSicher(place)) {
        rejected.push(`${update.fieldPath} (enthält möglicherweise Zugangsdaten oder ist leer — nicht übernommen)`);
        continue;
      }
      if (NO_DIRECTIVE.test(place)) {
        rejected.push(`${update.fieldPath} (keine Patientenverfügung — kein Ort übernommen)`);
        continue;
      }
      const existing = directiveDocument(result)?.location?.trim() ?? "";
      if (existing && existing !== place && !options?.overwrite) {
        rejected.push(`${update.fieldPath} (Konflikt — bestehender Wert bleibt)`);
        continue;
      }
      const status = directiveDocument(result)?.status;
      result = {
        ...result,
        documents: upsertDocument(result.documents ?? [], "patientenverfuegung", { location: place, ...(status ? {} : { status: "vorhanden" as const }) }),
        // A place means there is a Patientenverfügung; an open emergency-card answer follows (never a "nein").
        ...(result.emergencyCard?.hasPatientenverfuegung === null ? { emergencyCard: { ...result.emergencyCard, hasPatientenverfuegung: true } } : {}),
      };
      applied.push(update.fieldPath);
      continue;
    }

    if (update.fieldPath === DOCTOR_CONTACTS_APPEND_PATH) {
      // AP22 EA-08 (D-09): adds a trusted person; a name that matches a contact exactly is linked. Never a power of attorney.
      const name = typeof update.value === "string" ? update.value.trim().slice(0, 200) : "";
      if (!name || hasSicher(name) || isSecretLike(name)) {
        rejected.push(`${update.fieldPath} (enthält möglicherweise Zugangsdaten oder ist leer — nicht übernommen)`);
        continue;
      }
      const wishes = medicalStructured(result.medicalWishes);
      const member = (result.familyMembers ?? []).find((m) => m.name.trim().toLowerCase() === name.toLowerCase());
      const ref = member ? { id: member.id, name: member.name } : { name };
      if (!wishes.doctorContacts.some((r) => (ref.id ? r.id === ref.id : !r.id && r.name.toLowerCase() === name.toLowerCase()))) {
        result = { ...result, medicalWishes: { ...result.medicalWishes, wishes: { ...wishes, doctorContacts: [...wishes.doctorContacts, ref] } } };
      }
      applied.push(update.fieldPath);
      continue;
    }

    if (update.fieldPath === "emergencyCard.hasPatientenverfuegung" && typeof update.value === "boolean") {
      // Fable K-M3: card and document list are written together, so they never contradict each other.
      if (directiveStatus(result) !== "" && !options?.overwrite && hasDirectiveFor(directiveStatus(result), null) !== update.value && directiveStatus(result) !== "pruefen") {
        rejected.push(`${update.fieldPath} (Konflikt — bestehender Wert bleibt)`);
        continue;
      }
      result = { ...result, ...withDirectiveAnswer(result, update.value) };
      applied.push(update.fieldPath);
      continue;
    }

    // Owner order 01.12.2026: no IBAN, card number, PIN or password goes into the folder.
    if (typeof update.value === "string" && hasSicher(update.value)) {
      rejected.push(`${update.fieldPath} (enthält möglicherweise Zugangsdaten — nicht übernommen)`);
      continue;
    }

    const current = getNestedValue(result, update.fieldPath);
    const hasExisting =
      current !== null &&
      current !== undefined &&
      current !== "" &&
      current !== false;

    if (hasExisting && !options?.overwrite && String(current) !== String(update.value)) {
      rejected.push(`${update.fieldPath} (Konflikt — bestehender Wert bleibt)`);
      continue;
    }

    try {
      result = setNestedValue(result, update.fieldPath, update.value);
      applied.push(update.fieldPath);
    } catch {
      rejected.push(update.fieldPath);
    }
  }

  result.lastSaved = new Date().toISOString();
  return { data: result, applied, rejected };
}

export function validateUpdates(updates: SuggestedUpdate[]): { valid: SuggestedUpdate[]; invalid: string[] } {
  const valid: SuggestedUpdate[] = [];
  const invalid: string[] = [];
  for (const u of updates) {
    if (isAllowedFieldPath(u.fieldPath)) valid.push(u);
    else invalid.push(u.fieldPath);
  }
  return { valid, invalid };
}
