import { isTestamentPreparationEnabled } from "@/lib/flags/testament-preparation";
import { SUNNI_NUCLEAR_FAMILY_V1, isRuleSetDisplayable } from "@/lib/inheritance";
import { TestamentVorbereitung } from "./vorbereitung-client";

/**
 * Server part of the testament preparation. The farāʾiḍ rule set and calculator (src/lib/inheritance, server-only)
 * stay on the server; the client component only receives id, version and whether the rule set is released.
 */
export default function TestamentVorbereitungPage() {
  const r = SUNNI_NUCLEAR_FAMILY_V1;
  return <TestamentVorbereitung regelwerk={{ id: r.id, version: r.version, freigegeben: isRuleSetDisplayable(r, isTestamentPreparationEnabled()) }} />;
}
