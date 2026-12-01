import type { FamilyMember, PersonRef } from "@/lib/domain/types";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import { looksSecret } from "@/lib/validation/secret-guard";

/**
 * Several people from "Familie & Kontakte" for one wish (D-08, D-31). Each reference keeps the name
 * as fallback text, so a contact that is renamed or removed never takes the entry with it.
 */

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export const MAX_PERSON_REFS = 50;

/** For untrusted input: well-formed references only, no duplicates, limited length. */
export function normalizePersonRefs(raw: unknown): PersonRef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: PersonRef[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    const id = text(item.id).slice(0, 100);
    const name = text(item.name).trim().slice(0, 200);
    if (!id && !name) continue;
    const key = id ? `id:${id}` : `name:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(id ? { id, name } : { name });
    if (result.length >= MAX_PERSON_REFS) break;
  }
  return result;
}

/** The name to show: the current contact name if the contact still exists, else the kept text. */
export function personRefName(ref: PersonRef, members: readonly FamilyMember[]): string {
  const member = ref.id ? members.find((m) => m.id === ref.id) : undefined;
  return (member?.name.trim() || ref.name.trim()) ?? "";
}

/** Names for outputs, in order, without empty ones. A typed "name" that looks like a secret is withheld. */
export function personRefNames(refs: readonly PersonRef[] | undefined, members: readonly FamilyMember[]): string[] {
  return (refs ?? [])
    .map((r) => personRefName(r, members))
    .filter(Boolean)
    .map((n) => (looksSecret(n) ? SECRET_WITHHELD : n));
}

/** Exclusive options ("only …", "decide later") stand alone, also in imported data. */
export function applyExclusive<T extends string>(values: T[], exclusive: readonly T[]): T[] {
  const ex = values.find((v) => exclusive.includes(v));
  return ex ? [ex] : values;
}

export function toggleMemberRef(refs: readonly PersonRef[], member: FamilyMember): PersonRef[] {
  return refs.some((r) => r.id === member.id) ? refs.filter((r) => r.id !== member.id) : [...refs, { id: member.id, name: member.name }];
}
