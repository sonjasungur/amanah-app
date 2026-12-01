"use client";

import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useSecretFindings } from "@/lib/storage/secret-findings";
import { pickDataFields } from "@/lib/store/store-utils";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { findingLabel, KEY_MARK, withoutMarked } from "@/lib/validation/secret-scan";
import { Button } from "@/components/ui/button";

/** Replaces the marked parts at the given fields in the folder by "[entfernt]" (one change per section). */
export function applyWithoutMarked(findings: readonly { path: string }[]): void {
  const store = useAmanahStore.getState();
  const data = pickDataFields(store);
  const cleaned = withoutMarked(data, findings);
  const patch: Partial<AmanahOrdnerData> = {};
  for (const section of new Set(findings.map((f) => f.path.split(/[.[]/)[0]))) {
    const key = section as keyof AmanahOrdnerData;
    if (cleaned[key] !== data[key]) (patch as Record<string, unknown>)[key] = cleaned[key];
  }
  if (Object.keys(patch).length) store.updateSections(patch);
}

/**
 * Fable S4: after a refused save, the fields the account did not take (place and kind, never the
 * value) and the offer to take everything else without the marked parts ("[entfernt]").
 */
export function SecretFindingsNotice() {
  const findings = useSecretFindings((s) => s.findings);
  if (!findings.length) return null;
  const fixable = findings.some((f) => !f.path.includes(KEY_MARK));
  return (
    <div className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm" role="alert" data-testid="secret-findings-notice">
      <p className="font-semibold text-destructive">Nicht übernommen, weil ein Text wie eine Nummer oder ein Code aussieht:</p>
      <ul className="list-disc pl-5 mt-1" data-testid="secret-findings-list">
        {[...new Set(findings.map(findingLabel))].map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ul>
      {fixable && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-2"
          data-testid="secret-findings-remove"
          onClick={() => applyWithoutMarked(findings)}
        >
          Ohne markierte Teile übernehmen
        </Button>
      )}
    </div>
  );
}
