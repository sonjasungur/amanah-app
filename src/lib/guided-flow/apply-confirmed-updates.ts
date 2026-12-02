import type { AmanahOrdnerData } from "@/lib/domain/types";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { getNestedValue } from "@/lib/domain/validation";
import { DEBTS_APPEND_PATH, DIGITAL_LEGACY_APPEND_PATH, isAllowedFieldPath } from "./config";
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
