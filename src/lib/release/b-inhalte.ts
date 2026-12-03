import "server-only";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { FACHGEBIETE, RELEASE_ENTRIES, contentHash, isReleased, stabil, type Fachgebiet, type ReleaseEntry } from "./release-list";
import { mindestErfuellt } from "./mindest-fachgebiete";
import { ERBRECHT_INHALTE, inhaltFreigegeben, type ErbrechtEintraege, type ErbrechtInhalt } from "./erbrecht-freigabe";
import { OPTION_NOTES, PRAYER_PLACE_SOURCE, RULE_SETS, type RuleText } from "@/lib/vorsorge/rule-texts";
import { LETTER_TEMPLATE_SET } from "@/lib/vorsorge/digital-letter-templates";
import { CHECKLIST_ENTRIES } from "@/lib/burial/checklist-data";
import { CHECKLIST_INCOMPLETE, filterChecklist, type ChecklistEntry, type ChecklistTarget } from "@/lib/burial/checklists";
import { LETTER_STATUS_RELEASED, type LetterTemplate, type LetterTemplateSet } from "@/lib/vorsorge/digital-letters";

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
 *
 * Fable Nachprüfung 1: the release is also bound to the scope (RC-N1: field "geltung" of the register entry, every
 * source field that decides to whom, where and how a text is shown) and, for rule texts, to the subject areas and the
 * place where the text appears (RC-N2). A register entry without scope releases nothing. Released answers carry
 * freigegeben:true, so they are no longer marked as unreviewed; an incomplete checklist says so (RC-N6).
 */

export const REGEL_VERSION = "v3-20261201";

/** The wording of a template as registered (all its text fields, unchanged, one per line). */
export function vorlageText(t: LetterTemplate): string {
  return [t.titel, t.betreff, t.text, ...(t.schritte ?? []), ...t.anlagen, ...t.versandweg, ...Object.values(t.anbieter_links ?? {}), ...t.hinweise, ...t.quelle].join("\n");
}
export const vorlageId = (t: Pick<LetterTemplate, "id">) => `vorlage.${t.id}`;

const ohne = (o: object, felder: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !felder.includes(k)));
const VORLAGE_TEXT = ["id", "titel", "betreff", "text", "schritte", "anlagen", "versandweg", "hinweise", "quelle"];
const CHECKLISTE_TEXT = ["id", "titel", "bedingung", "dokument", "behoerde", "bezugsquelle", "verantwortlich", "hinweis", "quelle_link"];

/**
 * RC-N1: the scope of a template: every field that is not plain wording (category, kind, placeholders, provider links,
 * and any field added later), the header fields that go out with it, and a fingerprint of the whole entry (so that
 * moving a line between two fields counts as a change). scripts/release-geltung.mjs computes the same.
 */
export function vorlageGeltung(t: LetterTemplate, set: LetterTemplateSet = LETTER_TEMPLATE_SET) {
  const kopf = { status: set.status, rule: set.rule, briefkopf: set.briefkopf };
  return stabil({ ...ohne(t, VORLAGE_TEXT), kopf, aufbau: contentHash(stabil(t)) }) as Record<string, unknown>;
}

/** The wording of a checklist entry as registered (all its text fields, unchanged, one per line). */
export function checklisteText(e: ChecklistEntry): string {
  return [e.titel, e.bedingung ?? "", e.dokument, e.behoerde, e.bezugsquelle, e.verantwortlich, e.hinweis, e.quelle_link].join("\n");
}
export const checklisteId = (e: Pick<ChecklistEntry, "id">) => `checkliste.${e.id}`;

/** RC-N1: the scope of a checklist entry (states, countries, transport, verified state, source quality, date, …). */
export function checklisteGeltung(e: ChecklistEntry) {
  return stabil({ ...ohne(e, CHECKLISTE_TEXT), aufbau: contentHash(stabil(e)) }) as Record<string, unknown>;
}

export const ALLE_REGELN: readonly RuleText[] = [...Object.values(RULE_SETS).flat(), ...Object.values(OPTION_NOTES), PRAYER_PLACE_SOURCE];

/** Where a rule text appears: the rule box, the option it comments on, or the source line of the prayer place. */
export function regelOrt(r: Pick<RuleText, "id">): string {
  const orte = [
    ...Object.entries(RULE_SETS).filter(([, l]) => l.some((x) => x.id === r.id)).map(([k]) => `kasten:${k}`),
    ...Object.entries(OPTION_NOTES).filter(([, n]) => n.id === r.id).map(([k]) => `option:${k}`),
    ...(PRAYER_PLACE_SOURCE.id === r.id ? ["quelle:gebetsort"] : []),
  ];
  return orte.join(",");
}

/** The content hash a release of a rule text is bound to: wording, status, subject areas (RC-N2) and place. */
export const regelHash = (r: RuleText, fachgebiete: readonly Fachgebiet[], geltung: string = regelOrt(r)) =>
  contentHash({ id: r.id, text: r.text, status: r.status, fachgebiete: [...fachgebiete], geltung });

export interface BFreigabe {
  preview?: boolean;
  areas?: unknown;
  /** Release list of Strang C (rule texts). */
  entries?: readonly ReleaseEntry[];
  /** Per-text records of the inheritance register (templates, checklists). */
  eintraege?: ErbrechtEintraege;
  /** Register entries of the templates and checklists; default: the shipped register. */
  register?: readonly ErbrechtInhalt[];
  /** Templates with their header; default: the shipped set. */
  vorlagen?: LetterTemplateSet;
}

export function regelFreigegeben(r: RuleText, { areas = FACHGEBIETE, entries = RELEASE_ENTRIES }: BFreigabe = {}): boolean {
  const e = entries.find((x) => x.art === "regeltext" && x.id === r.id) as (ReleaseEntry & { text?: string; geltung?: string }) | undefined;
  const ort = regelOrt(r);
  if (!e || e.text !== r.text || !ort || e.geltung !== ort) return false;
  // RC-N9: an entry without marks needs all three areas (isReleased); a marked one must contain the minimum.
  if (!mindestErfuellt("regeltext", r.id, r.text, e.fachgebiete?.length ? e.fachgebiete : ["religion", "medizin", "recht"])) return false;
  return isReleased("regeltext", r.id, e.version, regelHash(r, e.fachgebiete ?? [], ort), entries, areas as never);
}

/** Register entry with exactly this wording and scope, subject areas released and the text's own record valid. */
function registerFreigegeben(id: string, text: string, geltung: Record<string, unknown>, { areas = FACHGEBIETE, eintraege, register = ERBRECHT_INHALTE }: BFreigabe): boolean {
  const reg = register.find((x) => x.id === id);
  if (!reg || reg.text !== text || !reg.geltung || JSON.stringify(stabil(reg.geltung)) !== JSON.stringify(geltung)) return false;
  return inhaltFreigegeben(reg, areas, eintraege);
}

export function vorlageFreigegeben(t: LetterTemplate, f: BFreigabe = {}): boolean {
  return registerFreigegeben(vorlageId(t), vorlageText(t), vorlageGeltung(t, f.vorlagen), f);
}

export function checklistenEintragFreigegeben(e: ChecklistEntry, f: BFreigabe = {}): boolean {
  return registerFreigegeben(checklisteId(e), checklisteText(e), checklisteGeltung(e), f);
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
  // RC-N6: rule boxes with locked texts are named, so the page can mark them as incomplete.
  const unvollstaendig = (Object.keys(rules) as (keyof typeof RULE_SETS)[]).filter((k) => rules[k].length < RULE_SETS[k].length);
  return { preview: true as const, freigegeben: true as const, unvollstaendig, rules, notes, ...(prayerPlaceSource ? { prayerPlaceSource } : {}) };
}

/** Answer of GET /api/digitaler-nachlass/vorlagen. */
export function vorlagenAntwort(f: BFreigabe = {}) {
  const preview = f.preview ?? isKnowledgePreviewEnabled();
  if (!preview) return { preview: false as const };
  const set = f.vorlagen ?? LETTER_TEMPLATE_SET;
  const vorlagen = set.vorlagen.filter((t) => vorlageFreigegeben(t, f));
  if (!vorlagen.length) return { preview: false as const };
  // RC-N6: only released templates go out, so the draft mark of the file header is replaced.
  return { preview: true as const, ...set, status: LETTER_STATUS_RELEASED, freigegeben: true as const, vorlagen };
}

/** Answer of GET /api/bestattung/checkliste for a parsed target. */
export function checklisteAntwort(target: ChecklistTarget, f: BFreigabe = {}) {
  const preview = f.preview ?? isKnowledgePreviewEnabled();
  if (!preview) return { preview: false as const };
  const frei = CHECKLIST_ENTRIES.filter((e) => checklistenEintragFreigegeben(e, f));
  if (!frei.length) return { preview: false as const };
  const liste = filterChecklist(frei, target);
  // RC-N6: a list with locked entries for this target is marked as incomplete.
  const unvollstaendig = liste.entries.length < filterChecklist(CHECKLIST_ENTRIES, target).entries.length;
  return { preview: true as const, freigegeben: true as const, unvollstaendig, entries: liste.entries, missing: unvollstaendig ? [...liste.missing, CHECKLIST_INCOMPLETE] : liste.missing };
}
