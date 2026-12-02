import "server-only";
import raw from "@/lib/digital-letters/schreibvorlagen-digital.json";
import type { LetterTemplate, LetterTemplateSet } from "@/lib/vorsorge/digital-letters";

/**
 * SERVER ONLY (knowledge-client-bundle test): the unreviewed letter templates
 * (recherche/schreibvorlagen-digital.json, copied unchanged). Served by /api/digitaler-nachlass/vorlagen
 * only with the preview switch.
 */
interface TemplateFile {
  hinweis: string;
  grundregel: string;
  briefkopf: { absender: string; empfaenger: string };
  vorlagen: LetterTemplate[];
}

const FILE = raw as unknown as TemplateFile;

export const LETTER_TEMPLATE_SET: LetterTemplateSet = {
  status: FILE.hinweis,
  rule: FILE.grundregel,
  briefkopf: { absender: FILE.briefkopf.absender, empfaenger: FILE.briefkopf.empfaenger },
  vorlagen: FILE.vorlagen,
};
