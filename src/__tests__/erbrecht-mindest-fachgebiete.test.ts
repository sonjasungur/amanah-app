import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as b from "@/lib/release/b-inhalte";
import { ERBRECHT_INHALTE, erbrechtInhaltHash, inhaltFreigegeben, type ErbrechtInhalt } from "@/lib/release/erbrecht-freigabe";
import { mindestFachgebiete } from "@/lib/release/mindest-fachgebiete";
import { RELEASE_ENTRIES, type Fachgebiet, type ReleaseEntry } from "@/lib/release/release-list";
import { CHECKLIST_ENTRIES } from "@/lib/burial/checklist-data";
import { ALLE_FACHGEBIETE, bFreigabe, regelEintraegeFreigegeben } from "./helpers/b-freigabe";
import { EINTRAEGE_FREIGEGEBEN } from "./helpers/erbrecht-freigabe";

/**
 * Fable RC-N9: the subject-area mark has a lower bound outside the editable registers. Dropping an area and computing a
 * new hash must not open a text, neither at runtime nor in the check scripts. All releases here are simulated.
 */
const ROOT = path.resolve(__dirname, "..", "..");
const json = (rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
const TABELLE = json("src/lib/release/mindest-fachgebiete.json") as Record<"erbrecht" | "regeltext", Record<string, Fachgebiet[]>>;
const REGELN = RELEASE_ENTRIES.filter((e) => e.art === "regeltext") as (ReleaseEntry & { text: string })[];
const ALLE: Fachgebiet[] = ["religion", "medizin", "recht"];

/** A release record that matches the (changed) entry exactly: everything a new release could recompute. */
const neuFreigegeben = (x: ErbrechtInhalt) => ({ [x.id]: { ...(EINTRAEGE_FREIGEGEBEN[x.id] as object), aktiv: true, pruefung: "freigegeben", bericht: "Testbericht", datum: "2030-01-01", hash: erbrechtInhaltHash(x) } });
const offen = (x: ErbrechtInhalt) => inhaltFreigegeben(x, ALLE_FACHGEBIETE, neuFreigegeben(x));
const registerEintrag = (id: string) => ERBRECHT_INHALTE.find((x) => x.id === id)!;

const F = bFreigabe(true);
const regelMit = (id: string, fachgebiete: Fachgebiet[] | undefined) => {
  const r = b.ALLE_REGELN.find((x) => x.id === id)!;
  const entries = regelEintraegeFreigegeben().map((e) => (e.id === id ? { ...e, fachgebiete, hash: b.regelHash(r, fachgebiete ?? []) } : e));
  return b.regelFreigegeben(r, { areas: ALLE_FACHGEBIETE, entries });
};

describe("RC-N9: Mindest-Fachgebiete, Laufzeit", () => {
  it("die Tabelle deckt genau die Register ab und verlangt mindestens die jetzigen Fachgebiete", () => {
    expect(Object.keys(TABELLE.erbrecht).sort()).toEqual(ERBRECHT_INHALTE.map((x) => x.id).sort());
    expect(Object.keys(TABELLE.regeltext).sort()).toEqual(REGELN.map((x) => x.id).sort());
    for (const x of ERBRECHT_INHALTE) expect([...mindestFachgebiete("erbrecht", x.id, x.text)!].sort(), x.id).toEqual([...x.fachgebiete].sort());
    for (const x of REGELN) expect([...mindestFachgebiete("regeltext", x.id, x.text)!].sort(), x.id).toEqual([...x.fachgebiete!].sort());
  });

  it("Registereinträge: jedes weggelassene Fachgebiet sperrt, auch mit neu berechnetem Hash", () => {
    for (const x of ERBRECHT_INHALTE) {
      expect(offen(x), x.id).toBe(true);
      for (const g of x.fachgebiete) {
        const rest = x.fachgebiete.filter((a) => a !== g);
        const ersatz = rest.length ? rest : ALLE.filter((a) => a !== g).slice(0, 1);
        expect(offen({ ...x, fachgebiete: ersatz }), `${x.id} ohne ${g}`).toBe(false);
      }
    }
  });

  it("Regeltexte: jedes weggelassene Fachgebiet sperrt, auch mit neu berechnetem Hash", () => {
    for (const x of REGELN) {
      expect(regelMit(x.id, x.fachgebiete), x.id).toBe(true);
      for (const g of x.fachgebiete!) {
        const rest = x.fachgebiete!.filter((a) => a !== g);
        const ersatz = rest.length ? rest : ALLE.filter((a) => a !== g).slice(0, 1);
        expect(regelMit(x.id, ersatz), `${x.id} ohne ${g}`).toBe(false);
      }
    }
  });

  it("Fables Proben: Todesbescheinigung ohne medizin und KAFAN_RULES.1 ohne recht bleiben gesperrt", () => {
    const id = "checkliste.de-todesbescheinigung";
    const ohne = { ...registerEintrag(id), fachgebiete: ["recht"] as Fachgebiet[] };
    const quelle = CHECKLIST_ENTRIES.find((e) => b.checklisteId(e) === id)!;
    const register = ERBRECHT_INHALTE.map((x) => (x.id === id ? ohne : x));
    const areas = { religion: true, medizin: false, recht: true };
    expect(b.checklistenEintragFreigegeben(quelle, { ...F, areas, register, eintraege: { ...EINTRAEGE_FREIGEGEBEN, ...neuFreigegeben(ohne) } })).toBe(false);
    expect(regelMit("form:rule-texts:KAFAN_RULES.1", ["religion"])).toBe(false);
  });

  it("zusätzliche Fachgebiete bleiben erlaubt; fehlende Markierung braucht alle drei", () => {
    const x = registerEintrag("norm.form");
    expect(offen({ ...x, fachgebiete: ALLE })).toBe(true);
    expect(regelMit("form:rule-texts:GHUSL_RULES.1", ALLE)).toBe(true);
    expect(regelMit("form:rule-texts:KAFAN_RULES.1", undefined)).toBe(true);
  });

  it("fail-closed: unbekannte Ids (auch Objekt-Eigenschaften) werden nie ausgegeben", () => {
    for (const id of ["norm.unbekannt", "constructor", "__proto__"]) {
      const x = { ...registerEintrag("norm.form"), id, fachgebiete: ALLE };
      const record = { ...(EINTRAEGE_FREIGEGEBEN["norm.form"] as object), hash: erbrechtInhaltHash(x) };
      expect(inhaltFreigegeben(x, ALLE_FACHGEBIETE, Object.fromEntries([[id, record]])), id).toBe(false);
      expect(mindestFachgebiete("regeltext", id, "Text"), id).toBeNull();
    }
  });

  it("neuer Wortlaut mit Stichwort hebt die Untergrenze an", () => {
    const x = registerEintrag("norm.form");
    expect(offen({ ...x, text: `${x.text} Ärztliche Behandlung.` })).toBe(false);
    expect(offen({ ...x, text: `${x.text} Ärztliche Behandlung.`, fachgebiete: [...x.fachgebiete, "medizin"] })).toBe(true);
  });
});

describe("RC-N9: Mindest-Fachgebiete, Prüfskripte", () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), "mindest-"));
  const register = json("src/lib/release/erbrecht-inhalte.json");
  const erbrecht = (inhalte: unknown[]) => {
    const d = dir();
    writeFileSync(path.join(d, "r.json"), JSON.stringify({ ...register, inhalte }));
    writeFileSync(path.join(d, "l.json"), JSON.stringify({ fachgebiete: ALLE_FACHGEBIETE, inhalte: [] }));
    return spawnSync("node", ["scripts/validate-erbrecht-release.mjs", path.join(d, "r.json"), path.join(d, "l.json")], { cwd: ROOT, encoding: "utf8" });
  };
  const islamisch = (inhalte: unknown[]) => {
    const d = dir();
    writeFileSync(path.join(d, "l.json"), JSON.stringify({ fachgebiete: ALLE_FACHGEBIETE, inhalte }));
    writeFileSync(path.join(d, "f.json"), JSON.stringify({ freigaben: ["religion-redaktionell", "medizin", "recht"].map((id) => ({ id, status: "freigegeben", pruefer: "Test", datum: "2030-01-01", dokument: "test" })) }));
    return spawnSync("node", ["scripts/validate-islamic-release.mjs", "--list", path.join(d, "l.json"), "--freigaben", path.join(d, "f.json")], { cwd: ROOT, encoding: "utf8" });
  };
  const aktiv = (x: ErbrechtInhalt) => ({ ...x, freigabe: neuFreigegeben(x)[x.id] });
  const ohneErstes = (g: readonly Fachgebiet[]) => (g.length > 1 ? g.slice(1) : ALLE.filter((a) => a !== g[0]).slice(0, 1));
  const ohneLetztes = (g: readonly Fachgebiet[]) => (g.length > 1 ? g.slice(0, -1) : ALLE.filter((a) => a !== g[0]).slice(-1));

  it("Erbrecht-Register: Weglassen mit neu berechnetem Hash ist für jeden Eintrag ein Befund, aktiv oder inaktiv", () => {
    for (const kuerzen of [ohneErstes, ohneLetztes]) {
      const geaendert = ERBRECHT_INHALTE.map((x) => ({ ...x, fachgebiete: kuerzen(x.fachgebiete) }));
      for (const inhalte of [geaendert.map(aktiv), geaendert]) {
        const r = erbrecht(inhalte);
        expect(r.status).toBe(1);
        for (const x of ERBRECHT_INHALTE) expect(r.stderr, x.id).toContain(`${x.id}: Mindest-Fachgebiet`);
        expect(r.stderr).not.toContain("Inhalts-Hash passt nicht");
      }
    }
  }, 30000);

  it("Erbrecht-Register: Probe Todesbescheinigung; zusätzliche Gebiete ohne Befund; unbekannte Id ist ein Befund", () => {
    const x = registerEintrag("checkliste.de-todesbescheinigung");
    const r = erbrecht([aktiv({ ...x, fachgebiete: ["recht"] })]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("checkliste.de-todesbescheinigung: Mindest-Fachgebiet medizin fehlt");
    const mehr = erbrecht([aktiv({ ...x, fachgebiete: ALLE })]);
    expect(mehr.status, mehr.stderr).toBe(0);
    const fremd = erbrecht([{ ...registerEintrag("norm.form"), id: "norm.unbekannt" }]);
    expect(fremd.status).toBe(1);
    expect(fremd.stderr).toContain("norm.unbekannt: keine Mindest-Fachgebiete festgelegt");
  }, 30000);

  it("Regeltexte: Weglassen mit neu berechnetem Hash ist ein Befund, aktiv oder inaktiv; unbekannte Id ebenso", () => {
    const frei = regelEintraegeFreigegeben().filter((e) => e.art === "regeltext") as (ReleaseEntry & { text: string; status: string; geltung: string })[];
    const gut = islamisch(frei);
    expect(gut.status, gut.stderr).toBe(0);
    for (const kuerzen of [ohneErstes, ohneLetztes]) {
      const geaendert = frei.map((e) => {
        const r = b.ALLE_REGELN.find((x) => x.id === e.id)!;
        const fachgebiete = kuerzen(e.fachgebiete!);
        return { ...e, fachgebiete, fachgebieteAbgeleitet: [], hash: b.regelHash(r, fachgebiete) };
      });
      for (const inhalte of [geaendert, geaendert.map((e) => ({ ...e, aktiv: false }))]) {
        const r = islamisch(inhalte);
        expect(r.status).toBe(1);
        for (const e of frei) expect(r.stderr, e.id).toContain(`${e.id}: Mindest-Fachgebiet`);
        expect(r.stderr).not.toContain("Inhalts-Hash passt nicht");
      }
    }
    const fremd = islamisch([{ ...frei[0], id: "form:rule-texts:UNBEKANNT", aktiv: false }]);
    expect(fremd.status).toBe(1);
    expect(fremd.stderr).toContain("UNBEKANNT: keine Mindest-Fachgebiete festgelegt");
  }, 30000);

  it("App und Prüfskript rechnen dieselbe Untergrenze", async () => {
    const skript = await import("../../scripts/release-mindest.mjs");
    const proben: ["erbrecht" | "regeltext", { id: string; text: string }[]][] = [["erbrecht", [...ERBRECHT_INHALTE]], ["regeltext", REGELN]];
    for (const [art, liste] of proben) {
      for (const x of liste) {
        for (const text of [x.text, `${x.text} Ärztliche Behandlung nach § 1 BGB.`]) {
          expect(skript.mindestFachgebiete(art, x.id, text), x.id).toEqual(mindestFachgebiete(art, x.id, text));
        }
      }
      expect(skript.mindestFachgebiete(art, "constructor", "x")).toBeNull();
    }
  });
});
