import "server-only";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { FACHGEBIETE, RELEASE_ENTRIES, contentHash, isReleased, type ReleaseEntry } from "./release-list";
import { ERBRECHT_INHALTE, erbrechtInhaltFreigegeben, type ErbrechtEintraege } from "./erbrecht-freigabe";
import { OPTION_NOTES, PRAYER_PLACE_SOURCE, RULE_SETS, type RuleText } from "@/lib/vorsorge/rule-texts";
import { LETTER_TEMPLATE_SET } from "@/lib/vorsorge/digital-letter-templates";
import { CHECKLIST_ENTRIES } from "@/lib/burial/checklist-data";
import { filterChecklist, type ChecklistEntry, type ChecklistTarget } from "@/lib/burial/checklists";
import type { LetterTemplate } from "@/lib/vorsorge/digital-letters";

/**
 * Owner 02.12.2026 (Fable RC-M3, released for the current integration state): the subject-matter content of
 * Strang B is in the release registers and is delivered only per released text, server-side and fail-closed, in
 * addition to the preview switch:
 *  - rule boxes of the Janazah forms (src/lib/vorsorge/rule-texts.ts, religious statements): one entry per rule text in
 *    src/lib/release/islamische-inhalte.json (art "regeltext", C mechanism isReleased with content hash);
 *  - letter templates of the digital estate (src/lib/digital-letters/schreibvorlagen-digital.json) and the burial and
 *    burial-law checklists (src/lib/burial/checklisten-bestattung.json), legal statements: one entry per template and
 *    per checklist entry in src/lib/release/erbrecht-inhalte.json (subject area recht, medizin where the text touches
 *    it; per-text release with hash).
 * A text goes out only if the preview switch is on AND it is released AND the register holds exactly the current
 * wording (a changed text is locked until it is entered again). Until then the routes answer {preview:false}, and the
 * forms show their neutral usage hints (AB-3 pattern). No subject area is released: nothing is delivered.
 */

export const REGEL_VERSION = "v3-20261201";

/** The wording of a template as registered (all its text fields, unchanged, one per line). */
export function vorlageText(t: LetterTemplate): string {
  return [t.titel, t.betreff, t.text, ...(t.schritte ?? []), ...t.anlagen, ...t.versandweg, ...Object.values(t.anbieter_links ?? {}), ...t.hinweise, ...t.quelle].join("\n");
}
export const vorlageId = (t: Pick<LetterTemplate, "id">) => `vorlage.${t.id}`;

/** The wording of a checklist entry as registered (all its text fields, unchanged, one per line). */
export function checklisteText(e: ChecklistEntry): string {
  return [e.titel, e.bedingung ?? "", e.dokument, e.behoerde, e.bezugsquelle, e.verantwortlich, e.hinweis, e.quelle_link].join("\n");
}
export const checklisteId = (e: Pick<ChecklistEntry, "id">) => `checkliste.${e.id}`;

/** The content hash a release of a rule text is bound to (C mechanism). */
export const regelHash = (r: RuleText) => contentHash({ id: r.id, text: r.text, status: r.status });

export const ALLE_REGELN: readonly RuleText[] = [...Object.values(RULE_SETS).flat(), ...Object.values(OPTION_NOTES), PRAYER_PLACE_SOURCE];

export interface BFreigabe {
  preview?: boolean;
  areas?: unknown;
  /** Release list of Strang C (rule texts). */
  entries?: readonly ReleaseEntry[];
  /** Per-text records of the inheritance register (templates, checklists). */
  eintraege?: ErbrechtEintraege;
}

export function regelFreigegeben(r: RuleText, { areas = FACHGEBIETE, entries = RELEASE_ENTRIES }: BFreigabe = {}): boolean {
  const e = entries.find((x) => x.art === "regeltext" && x.id === r.id) as (ReleaseEntry & { text?: string }) | undefined;
  return Boolean(e && e.text === r.text && isReleased("regeltext", r.id, e.version, regelHash(r), entries, areas as never));
}

function registerFreigegeben(id: string, text: string, { areas = FACHGEBIETE, eintraege }: BFreigabe): boolean {
  const reg = ERBRECHT_INHALTE.find((x) => x.id === id);
  return Boolean(reg && reg.text === text && erbrechtInhaltFreigegeben(id, areas, eintraege));
}

export function vorlageFreigegeben(t: LetterTemplate, f: BFreigabe = {}): boolean {
  return registerFreigegeben(vorlageId(t), vorlageText(t), f);
}

export function checklistenEintragFreigegeben(e: ChecklistEntry, f: BFreigabe = {}): boolean {
  return registerFreigegeben(checklisteId(e), checklisteText(e), f);
}

/** Answer of GET /api/vorsorge/regeln. */
export function regelnAntwort(f: BFreigabe = {}) {
  const preview = f.preview ?? isKnowledgePreviewEnabled();
  if (!preview) return { preview: false as const };
  const frei = (r: RuleText) => regelFreigegeben(r, f);
  const rules = Object.fromEntries(Object.entries(RULE_SETS).map(([k, v]) => [k, v.filter(frei)])) as { [K in keyof typeof RULE_SETS]: RuleText[] };
  const notes = Object.fromEntries(Object.entries(OPTION_NOTES).filter(([, n]) => frei(n)));
  const prayerPlaceSource = frei(PRAYER_PLACE_SOURCE) ? PRAYER_PLACE_SOURCE : undefined;
  if (!Object.values(rules).some((l) => l.length) && !Object.keys(notes).length && !prayerPlaceSource) return { preview: false as const };
  return { preview: true as const, rules, notes, ...(prayerPlaceSource ? { prayerPlaceSource } : {}) };
}

/** Answer of GET /api/digitaler-nachlass/vorlagen. */
export function vorlagenAntwort(f: BFreigabe = {}) {
  const preview = f.preview ?? isKnowledgePreviewEnabled();
  if (!preview) return { preview: false as const };
  const vorlagen = LETTER_TEMPLATE_SET.vorlagen.filter((t) => vorlageFreigegeben(t, f));
  if (!vorlagen.length) return { preview: false as const };
  return { preview: true as const, ...LETTER_TEMPLATE_SET, vorlagen };
}

/** Answer of GET /api/bestattung/checkliste for a parsed target. */
export function checklisteAntwort(target: ChecklistTarget, f: BFreigabe = {}) {
  const preview = f.preview ?? isKnowledgePreviewEnabled();
  if (!preview) return { preview: false as const };
  const frei = CHECKLIST_ENTRIES.filter((e) => checklistenEintragFreigegeben(e, f));
  if (!frei.length) return { preview: false as const };
  return { preview: true as const, ...filterChecklist(frei, target) };
}
