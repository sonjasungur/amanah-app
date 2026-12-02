import { vorbereitungHinweise } from "@/lib/release/erbrecht-freigabe";
import type { LawyerQuestion } from "@/lib/testament/lawyer-questions";

/** Simulated owner release of the subject areas religion and recht (tests only; the release list stays false). */
export const FREIGEGEBEN = { religion: true, medizin: false, recht: true } as const;

/** Norm reference of a lawyer question as the server delivers it after the release of "recht". */
export function norm(q: LawyerQuestion | undefined): string | undefined {
  if (!q) return undefined;
  return vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN }).normen[q.normId ?? q.id];
}

/** Step help with a legal or religious statement, as the server delivers it after the simulated release. */
export function schrittHilfe(stepId: string): string | undefined {
  return vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN }).schrittHilfe[stepId];
}
