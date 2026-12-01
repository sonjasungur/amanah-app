import { NextResponse } from "next/server";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { detectSecrets, type SecretArt } from "@/lib/validation/secret-guard";
import { PROTECTED_SECTIONS } from "@/lib/validation/protected-sections";

/**
 * Owner order 01.12.2026: the server refuses new texts with a "sicher" secret (IBAN, card number,
 * PIN/TAN, password, access or recovery code) in the protected sections, whatever the client does
 * (autosave, whole form, direct API call). Texts that are already stored are not refused (no data
 * loss for old entries; they are withheld in every output). The answer names the field path and the
 * kind, never the value; nothing is logged.
 */
export { PROTECTED_SECTIONS } from "@/lib/validation/protected-sections";

export interface SecretWriteFinding {
  path: string;
  art: SecretArt;
}

function strings(value: unknown, path: string, out: { path: string; text: string }[] = []): { path: string; text: string }[] {
  if (typeof value === "string") out.push({ path, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value as Record<string, unknown>)) strings(v, `${path}.${k}`, out);
  return out;
}

/** "sicher" hits in strings that are new compared with the stored folder. */
export function newSecretFindings(incoming: Partial<AmanahOrdnerData>, existing: Partial<AmanahOrdnerData> | null): SecretWriteFinding[] {
  const findings: SecretWriteFinding[] = [];
  for (const section of PROTECTED_SECTIONS) {
    if (!(section in incoming)) continue;
    const stored = new Set(strings(existing?.[section], section).map((s) => s.text));
    for (const { path, text } of strings(incoming[section], section)) {
      if (stored.has(text)) continue;
      for (const hit of detectSecrets(text)) if (hit.klasse === "sicher") findings.push({ path, art: hit.art });
    }
  }
  return findings;
}

export const SECRET_REJECTED_ERROR = "Nicht gespeichert: Ein Text sieht nach einer IBAN, Kartennummer, PIN oder einem Passwort aus. Bitte entferne die Nummer oder den Code.";

export function secretWriteRejected(incoming: Partial<AmanahOrdnerData>, existing: Partial<AmanahOrdnerData> | null): NextResponse | null {
  const findings = newSecretFindings(incoming, existing);
  if (!findings.length) return null;
  return NextResponse.json({ error: SECRET_REJECTED_ERROR, code: "secret_detected", findings }, { status: 422 });
}
