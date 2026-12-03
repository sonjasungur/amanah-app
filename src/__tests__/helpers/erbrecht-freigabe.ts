import { ERBRECHT_INHALTE, erbrechtInhaltHash, vorbereitungHinweise, type ErbrechtEintraege } from "@/lib/release/erbrecht-freigabe";
import type { LawyerQuestion } from "@/lib/testament/lawyer-questions";

/** Simulated owner release of the subject areas religion and recht (tests only; the release list stays false). */
export const FREIGEGEBEN = { religion: true, medizin: false, recht: true } as const;

/** Simulated per-text release record with the matching content hash (tests only; the register stays inactive). */
export function eintrag(id: string, text = ERBRECHT_INHALTE.find((x) => x.id === id)!.text, fachgebiete = ERBRECHT_INHALTE.find((x) => x.id === id)!.fachgebiete) {
  const geltung = ERBRECHT_INHALTE.find((x) => x.id === id)!.geltung;
  return { aktiv: true, pruefung: "freigegeben", hash: erbrechtInhaltHash({ id, text, fachgebiete, geltung }), bericht: "Testbericht", datum: "2030-01-01" };
}

/** Every text of the register released (tests only). */
export const EINTRAEGE_FREIGEGEBEN: ErbrechtEintraege = Object.fromEntries(ERBRECHT_INHALTE.map((x) => [x.id, eintrag(x.id)]));

/** Norm reference of a lawyer question as the server delivers it after the release of "recht" and of the text. */
export function norm(q: LawyerQuestion | undefined): string | undefined {
  if (!q) return undefined;
  return vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN }).normen[q.normId ?? q.id];
}

/** Step help with a legal or religious statement, as the server delivers it after the simulated release. */
export function schrittAussage(stepId: string): string | undefined {
  return vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN }).schrittAussage[stepId];
}
