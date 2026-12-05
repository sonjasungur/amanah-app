import { RELEASE_ENTRIES, type ReleaseEntry } from "@/lib/release/release-list";
import { ALLE_REGELN, regelHash, type BFreigabe } from "@/lib/release/b-inhalte";
import { EINTRAEGE_FREIGEGEBEN } from "./erbrecht-freigabe";

/**
 * Simulated owner release of all Strang-B contents (tests only; the shipped lists stay locked, Owner 02.12.2026,
 * Fable RC-M3): every subject area on, every rule text of the release list active with its content hash and both
 * reports, every template and checklist entry of the inheritance register with its own record.
 */
export const ALLE_FACHGEBIETE = { religion: true, medizin: true, recht: true } as const;

export function regelEintraegeFreigegeben(): ReleaseEntry[] {
  return RELEASE_ENTRIES.map((e) => {
    if (e.art !== "regeltext") return e;
    const r = ALLE_REGELN.find((x) => x.id === e.id)!;
    return { ...e, aktiv: true, pruefung: "redaktionell_quellengeprueft", hash: regelHash(r, e.fachgebiete ?? []), opusBericht: "Testbericht Opus", fableBericht: "Testbericht Fable", datum: "2030-01-01" };
  });
}

export function bFreigabe(preview = true): BFreigabe {
  return { preview, areas: ALLE_FACHGEBIETE, entries: regelEintraegeFreigegeben(), eintraege: EINTRAEGE_FREIGEGEBEN };
}
