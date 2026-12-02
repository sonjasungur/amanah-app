import "server-only";
import raw from "./checklisten-bestattung.json";
import { filterChecklist, type ChecklistEntry, type ChecklistResult, type ChecklistTarget } from "./checklists";

/**
 * SERVER ONLY (knowledge-client-bundle test): the unreviewed checklist entries
 * (recherche/checklisten-bestattung.json, copied unchanged). Served by /api/bestattung/checkliste
 * only with the preview switch.
 */
interface ChecklistFile {
  _kopf: string;
  eintraege: ChecklistEntry[];
}

const FILE = raw as unknown as ChecklistFile;

export const CHECKLIST_FILE_STATUS = FILE._kopf;
export const CHECKLIST_ENTRIES: readonly ChecklistEntry[] = FILE.eintraege;

export function checklistFor(target: ChecklistTarget): ChecklistResult {
  return filterChecklist(CHECKLIST_ENTRIES, target);
}
