import { createHash } from "node:crypto";
import releaseList from "./islamische-inhalte.json";

/**
 * The editorial release list for Islamic content (owner decision 01.12.2026; details in
 * the release module of the knowledge centre). Server only. Generic part without article data, so pages and
 * the help registry can check a release without reading the drafts.
 */
/** "regeltext": rule boxes of the Janazah forms (Strang B; Owner 02.12.2026, Fable RC-M3; src/lib/release/b-inhalte.ts). */
export type ReleaseKind = "artikel" | "hilfetext" | "seite" | "regeltext";
/** Fable check 8-H2: every subject area a content touches must be released (religion, medicine, law). */
export type Fachgebiet = "religion" | "medizin" | "recht";
/** docs/release/freigaben.json entry that documents the owner's release of a subject area (validate-release). */
export const FACHGEBIET_FREIGABE_ID: Record<Fachgebiet, string> = { religion: "religion-redaktionell", medizin: "medizin", recht: "recht" };

export interface ReleaseEntry {
  /** Subject areas the content touches; all must be released (FACHGEBIETE) before it is delivered. */
  fachgebiete?: Fachgebiet[];
  id: string;
  art: ReleaseKind;
  version: string | number;
  /** Content hash of what is delivered; a release for other content is void. */
  hash?: string | null;
  /** Released statements of an article with their own content hash. */
  teile?: Record<string, string> | null;
  pruefung: "ausstehend" | "redaktionell_quellengeprueft";
  opusBericht: string | null;
  fableBericht: string | null;
  datum: string | null;
  aktiv: boolean;
}

const LIST = releaseList as unknown as { fachgebiete?: Partial<Record<Fachgebiet, boolean>>; inhalte: ReleaseEntry[] };
export const RELEASE_ENTRIES: readonly ReleaseEntry[] = LIST.inhalte;
/** Owner's release per subject area (mirrors docs/release/freigaben.json, checked by validate-release). */
export const FACHGEBIETE: Readonly<Record<Fachgebiet, boolean>> = {
  religion: LIST.fachgebiete?.religion === true,
  medizin: LIST.fachgebiete?.medizin === true,
  recht: LIST.fachgebiete?.recht === true,
};

/** The value with all object keys sorted (array order is part of the content), for hashes and comparisons. */
export function stabil(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stabil);
  if (!value || typeof value !== "object") return value;
  const o = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => [k, stabil(o[k])]));
}

export function contentHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

export function activeEntry(art: ReleaseKind, id: string, version: string | number, entries: readonly ReleaseEntry[]): ReleaseEntry | undefined {
  const r = entries.find((x) => x.art === art && x.id === id);
  const ok =
    r &&
    r.aktiv === true &&
    r.pruefung === "redaktionell_quellengeprueft" &&
    String(r.version) === String(version) &&
    r.opusBericht?.trim() &&
    r.fableBericht?.trim() &&
    r.datum?.trim();
  return ok ? r : undefined;
}

/** True only for an active entry for exactly this version and content, after both checks, with both reports named. */
export function isReleased(
  art: ReleaseKind,
  id: string,
  version: string | number,
  hash: string,
  entries: readonly ReleaseEntry[] = RELEASE_ENTRIES,
  areas: Readonly<Record<Fachgebiet, boolean>> = FACHGEBIETE,
): boolean {
  const r = activeEntry(art, id, version, entries);
  // 8-H2: a text with a medical or legal part goes out only when every subject area it touches is released.
  // Fable H3: fail-closed – an entry without subject areas needs all three released.
  const fachgebiete: Fachgebiet[] = r?.fachgebiete?.length ? r.fachgebiete : ["religion", "medizin", "recht"];
  return Boolean(r && r.hash === hash && fachgebiete.every((f) => areas[f]));
}

