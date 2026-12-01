import releaseList from "@/lib/release/islamische-inhalte.json";
import type { FullArticle, ParagraphKind } from "./index";

/**
 * Owner decision 01.12.2026: Islamic content that has passed the internal source check (Opus) and the independent
 * check (Fable) is released editorially, per id and version. The list lives in src/lib/release/islamische-inhalte.json
 * (inside src so it is part of the server build; docs/ is not in the image). Agents prepare entries with
 * `aktiv: false`; only the owner sets `aktiv: true`. The production switch stays an owner action
 * (docs/release/freigaben.json, entry "religion-redaktionell"; checked by scripts/validate-release.mjs).
 *
 * Hard limits that no release lifts (inheritance calculator area, acceptance matrix 19a–19e):
 * - articles on the sub-topic "rechenbeispiele" are never released,
 * - paragraphs of the kind "beispiel" (worked cases, share calculations) are never delivered publicly.
 */
export type ReleaseKind = "artikel" | "hilfetext";
export interface ReleaseEntry {
  id: string;
  art: ReleaseKind;
  version: string | number;
  pruefung: "ausstehend" | "redaktionell_quellengeprueft";
  opusBericht: string | null;
  fableBericht: string | null;
  datum: string | null;
  aktiv: boolean;
}

export const RELEASE_ENTRIES: readonly ReleaseEntry[] = (releaseList as unknown as { inhalte: ReleaseEntry[] }).inhalte;

export const BLOCKED_SUBTOPICS: ReadonlySet<string> = new Set(["rechenbeispiele"]);
export const BLOCKED_PUBLIC_KINDS: ReadonlySet<ParagraphKind> = new Set<ParagraphKind>(["beispiel"]);

/** True only for an active entry for exactly this version, after both checks, with both reports named. */
export function isReleased(art: ReleaseKind, id: string, version: string | number, entries: readonly ReleaseEntry[] = RELEASE_ENTRIES): boolean {
  const r = entries.find((x) => x.art === art && x.id === id);
  return Boolean(
    r &&
      r.aktiv === true &&
      r.pruefung === "redaktionell_quellengeprueft" &&
      String(r.version) === String(version) &&
      r.opusBericht?.trim() &&
      r.fableBericht?.trim() &&
      r.datum?.trim(),
  );
}

export function isEditoriallyReleased(a: FullArticle, entries: readonly ReleaseEntry[] = RELEASE_ENTRIES): boolean {
  if (a.subtopicIds.some((s) => BLOCKED_SUBTOPICS.has(s))) return false;
  return isReleased("artikel", a.id, a.version, entries);
}

/** The public form of a released article: no worked cases (kind "beispiel") and no editorial open questions. */
export function publicArticle(a: FullArticle): FullArticle {
  return {
    ...a,
    openQuestions: [],
    sections: a.sections
      .map((s) => ({ ...s, paragraphs: s.paragraphs.filter((p) => !BLOCKED_PUBLIC_KINDS.has(p.kind)) }))
      .filter((s) => s.paragraphs.length > 0),
  };
}
