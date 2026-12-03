import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import * as b from "@/lib/release/b-inhalte";
import { ERBRECHT_INHALTE, erbrechtInhaltHash, inhaltFreigegeben, type ErbrechtInhalt } from "@/lib/release/erbrecht-freigabe";
import { RELEASE_ENTRIES } from "@/lib/release/release-list";
import { CHECKLIST_ENTRIES } from "@/lib/burial/checklist-data";
import { LETTER_TEMPLATE_SET } from "@/lib/vorsorge/digital-letter-templates";
import { CHECKLIST_INCOMPLETE, filterChecklist, type ChecklistEntry, type ChecklistResult } from "@/lib/burial/checklists";
import type { LetterTemplate, LetterTemplateSet } from "@/lib/vorsorge/digital-letters";
import { checklistEntryDetail } from "@/lib/vorsorge/burial-decision";
import { RULES_INCOMPLETE, clearUnreviewedCache } from "@/lib/vorsorge/unreviewed";
import { MEDICAL_PACKAGE_NOTE, MEDICAL_WISHES_NOTE } from "@/lib/vorsorge/medical-wishes";
import { BurialChecklist } from "@/components/vorsorge/burial-decision-editor";
import { RuleInfo } from "@/components/vorsorge/rule-info";
import { ALLE_FACHGEBIETE, bFreigabe, regelEintraegeFreigegeben } from "./helpers/b-freigabe";
import { EINTRAEGE_FREIGEGEBEN } from "./helpers/erbrecht-freigabe";

/**
 * Fable Nachprüfung 1 (5d3c5d8), findings RC-N1 to RC-N7 and the norm citations on /partner/vorschau. All releases
 * here are simulated; the shipped lists stay locked.
 */
const ROOT = path.resolve(__dirname, "..", "..");
const lies = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const json = (rel: string) => JSON.parse(lies(rel));

afterEach(() => {
  vi.unstubAllGlobals();
  clearUnreviewedCache();
});

/** A different value of the same shape. */
function geaendert(v: unknown): unknown {
  if (Array.isArray(v)) return [...v, "neu"];
  if (typeof v === "boolean") return !v;
  if (typeof v === "string") return `${v}x`;
  if (v && typeof v === "object") return { ...v, neu: "x" };
  return "neu";
}

const F = bFreigabe(true);
const registerEintrag = (id: string) => ERBRECHT_INHALTE.find((x) => x.id === id)!;
const mitRegister = (neu: ErbrechtInhalt) => ERBRECHT_INHALTE.map((x) => (x.id === neu.id ? neu : x));

describe("RC-N1: die Freigabe deckt den Geltungsbereich ab", () => {
  const checkliste = (feld: string) => CHECKLIST_ENTRIES.find((e) => feld in e)!;

  it.each(["gilt_fuer", "bundesland", "zielland", "transportart", "abgangs_bundesland", "stand", "verifiziert", "beleg"])("Checkliste: geändertes Feld %s sperrt, auch wenn das Register nachgezogen wird", (feld) => {
    const e = checkliste(feld);
    expect(b.checklistenEintragFreigegeben(e, F)).toBe(true);
    const neu = { ...e, [feld]: geaendert((e as unknown as Record<string, unknown>)[feld]) } as ChecklistEntry;
    // source changed, register unchanged
    expect(b.checklistenEintragFreigegeben(neu, F)).toBe(false);
    // register scope updated as well: the old release record no longer matches
    const reg = { ...registerEintrag(b.checklisteId(e)), geltung: b.checklisteGeltung(neu) };
    expect(b.checklistenEintragFreigegeben(neu, { ...F, register: mitRegister(reg) })).toBe(false);
    // only a new release of the new scope opens it again
    const eintraege = { ...EINTRAEGE_FREIGEGEBEN, [reg.id]: { ...(EINTRAEGE_FREIGEGEBEN[reg.id] as object), hash: erbrechtInhaltHash(reg) } };
    expect(b.checklistenEintragFreigegeben(neu, { ...F, register: mitRegister(reg), eintraege })).toBe(true);
  });

  it("Checkliste: neues Feld, entferntes Feld sperren", () => {
    const e = checkliste("beleg");
    expect(b.checklistenEintragFreigegeben({ ...e, gilt_auch: ["AT"] } as ChecklistEntry, F)).toBe(false);
    const ohne = { ...e };
    delete ohne.beleg;
    expect(b.checklistenEintragFreigegeben(ohne, F)).toBe(false);
  });

  const vorlage = (feld: keyof LetterTemplate) => LETTER_TEMPLATE_SET.vorlagen.find((t) => t[feld] !== undefined)!;

  it.each(["kategorie", "art", "platzhalter", "anbieter_links"] as const)("Schreibvorlage: geändertes Feld %s sperrt", (feld) => {
    const t = vorlage(feld);
    expect(b.vorlageFreigegeben(t, F)).toBe(true);
    const wert = feld === "anbieter_links" ? Object.fromEntries(Object.entries(t.anbieter_links!).map(([k, v]) => [`${k}-anders`, v])) : geaendert(t[feld]);
    const neu = { ...t, [feld]: wert } as LetterTemplate;
    expect(b.vorlageFreigegeben(neu, F)).toBe(false);
    const reg = { ...registerEintrag(b.vorlageId(t)), geltung: b.vorlageGeltung(neu) };
    expect(b.vorlageFreigegeben(neu, { ...F, register: mitRegister(reg) })).toBe(false);
  });

  it("Schreibvorlage: eine Zeile in ein anderes Textfeld verschoben (gleicher Wortlaut) sperrt", () => {
    const t = LETTER_TEMPLATE_SET.vorlagen.find((x) => x.anlagen.length > 1)!;
    const neu = { ...t, anlagen: t.anlagen.slice(0, -1), versandweg: [t.anlagen.at(-1)!, ...t.versandweg] };
    expect(b.vorlageText(neu)).toBe(b.vorlageText(t));
    expect(b.vorlageFreigegeben(neu, F)).toBe(false);
  });

  it.each([
    ["status (hinweis)", { status: "anders" }],
    ["rule (grundregel)", { rule: "anders" }],
    ["briefkopf", { briefkopf: { absender: "anders", empfaenger: "anders" } }],
  ])("Kopffeld %s: Änderung sperrt alle Vorlagen", (_name, patch) => {
    const vorlagen = { ...LETTER_TEMPLATE_SET, ...patch } as LetterTemplateSet;
    for (const t of vorlagen.vorlagen) expect(b.vorlageFreigegeben(t, { ...F, vorlagen }), t.id).toBe(false);
    expect(b.vorlagenAntwort({ ...F, vorlagen })).toEqual({ preview: false });
  });

  it("fail-closed: Registereintrag ohne Geltungsbereich gibt nichts frei, auch mit passendem Hash ohne ihn", () => {
    for (const id of [b.checklisteId(CHECKLIST_ENTRIES[0]), b.vorlageId(LETTER_TEMPLATE_SET.vorlagen[0])]) {
      for (const geltung of [undefined, {}]) {
        const reg = { ...registerEintrag(id), geltung };
        const record = { ...(EINTRAEGE_FREIGEGEBEN[id] as object), hash: erbrechtInhaltHash(reg) };
        expect(inhaltFreigegeben(reg, ALLE_FACHGEBIETE, { [id]: record }), id).toBe(false);
      }
    }
    const register = ERBRECHT_INHALTE.map((x) => ({ ...x, geltung: undefined }));
    expect(b.checklisteAntwort({ kind: "germany", bundesland: "BW" }, { ...F, register })).toEqual({ preview: false });
    expect(b.vorlagenAntwort({ ...F, register })).toEqual({ preview: false });
  });

  it("ausgeliefertes Register: jeder B-Eintrag trägt genau den Geltungsbereich der Quelle (App und Prüfskript gleich), nichts aktiv", async () => {
    const { bGeltungen } = await import("../../scripts/release-geltung.mjs");
    const skript = bGeltungen() as Map<string, unknown>;
    expect([...skript.keys()].filter((k) => /^(checkliste|vorlage)\./.test(k))).toHaveLength(77);
    for (const e of CHECKLIST_ENTRIES) {
      expect(registerEintrag(b.checklisteId(e)).geltung, e.id).toEqual(b.checklisteGeltung(e));
      expect(skript.get(b.checklisteId(e)), e.id).toEqual(b.checklisteGeltung(e));
    }
    for (const t of LETTER_TEMPLATE_SET.vorlagen) {
      expect(registerEintrag(b.vorlageId(t)).geltung, t.id).toEqual(b.vorlageGeltung(t));
      expect(skript.get(b.vorlageId(t)), t.id).toEqual(b.vorlageGeltung(t));
    }
    expect(ERBRECHT_INHALTE.filter((x) => x.freigabe.aktiv)).toEqual([]);
  });

  it("Prüfskript: B-Eintrag ohne oder mit abweichendem Geltungsbereich ist ein Befund; passend freigegeben ohne Befund", () => {
    const register = json("src/lib/release/erbrecht-inhalte.json");
    const lauf = (x: ErbrechtInhalt) => {
      const dir = mkdtempSync(path.join(tmpdir(), "geltung-"));
      writeFileSync(path.join(dir, "r.json"), JSON.stringify({ ...register, inhalte: [x] }));
      writeFileSync(path.join(dir, "l.json"), JSON.stringify({ fachgebiete: ALLE_FACHGEBIETE, inhalte: [] }));
      return spawnSync("node", ["scripts/validate-erbrecht-release.mjs", path.join(dir, "r.json"), path.join(dir, "l.json")], { cwd: ROOT, encoding: "utf8" });
    };
    const e = checkliste("abgangs_bundesland");
    const gut = { ...registerEintrag(b.checklisteId(e)), freigabe: EINTRAEGE_FREIGEGEBEN[b.checklisteId(e)] as ErbrechtInhalt["freigabe"] };
    expect(lauf(gut).status, lauf(gut).stderr).toBe(0);
    const ohne = lauf({ ...gut, geltung: undefined });
    expect(ohne.status).toBe(1);
    expect(ohne.stderr).toContain("geltung (Geltungsbereich) fehlt");
    for (const feld of Object.keys(gut.geltung!)) {
      const x = { ...gut, geltung: { ...gut.geltung, [feld]: geaendert(gut.geltung![feld]) } };
      // even with a record over the changed scope: it deviates from the source
      const r = lauf({ ...x, freigabe: { ...gut.freigabe, hash: erbrechtInhaltHash(x) } });
      expect(r.status, feld).toBe(1);
      expect(r.stderr, feld).toContain("weicht von der Quelle ab");
    }
  }, 30000);
});

describe("RC-N2: Fachgebiet und Ort der Regeltexte sind an die Freigabe gebunden", () => {
  const entries = regelEintraegeFreigegeben();
  const kafan = b.ALLE_REGELN.find((r) => r.id === "form:rule-texts:KAFAN_RULES.1")!;
  const mit = (patch: Record<string, unknown>) => entries.map((e) => (e.id === kafan.id ? { ...e, ...patch } : e));

  it.each([
    ["Fachgebiet recht entfernt", { fachgebiete: ["religion"] }],
    ["Fachgebiet ergänzt", { fachgebiete: ["religion", "recht", "medizin"] }],
    ["Fachgebiete fehlen", { fachgebiete: undefined }],
    ["Ort fehlt", { geltung: undefined }],
    ["anderer Ort", { geltung: "kasten:ghusl" }],
  ])("gesperrt: %s", (_name, patch) => {
    expect(b.regelFreigegeben(kafan, { areas: ALLE_FACHGEBIETE, entries })).toBe(true);
    expect(b.regelFreigegeben(kafan, { areas: ALLE_FACHGEBIETE, entries: mit(patch) })).toBe(false);
  });

  it("ausgeliefert: jeder Regeltext trägt seinen Ort", () => {
    for (const r of b.ALLE_REGELN) {
      const e = RELEASE_ENTRIES.find((x) => x.art === "regeltext" && x.id === r.id) as unknown as { geltung: string };
      expect(e.geltung, r.id).toBe(b.regelOrt(r));
      expect(e.geltung, r.id).not.toBe("");
    }
  });

  it("Prüfskript: aktiver Regeltext mit geändertem Fachgebiet ist ein Befund", () => {
    const lauf = (eintrag: unknown) => {
      const dir = mkdtempSync(path.join(tmpdir(), "regel-"));
      writeFileSync(path.join(dir, "l.json"), JSON.stringify({ fachgebiete: ALLE_FACHGEBIETE, inhalte: [eintrag] }));
      writeFileSync(path.join(dir, "f.json"), JSON.stringify({ freigaben: ["religion-redaktionell", "medizin", "recht"].map((id) => ({ id, status: "freigegeben", pruefer: "Test", datum: "2030-01-01", dokument: "test" })) }));
      return spawnSync("node", ["scripts/validate-islamic-release.mjs", "--list", path.join(dir, "l.json"), "--freigaben", path.join(dir, "f.json")], { cwd: ROOT, encoding: "utf8" });
    };
    const gut = entries.find((e) => e.id === kafan.id)!;
    expect(lauf(gut).status, lauf(gut).stderr).toBe(0);
    for (const patch of [{ fachgebiete: ["religion"], fachgebieteAbgeleitet: ["religion"] }, { geltung: "kasten:ghusl" }, { geltung: undefined }]) {
      const r = lauf({ ...gut, ...patch });
      expect(r.status, JSON.stringify(patch)).toBe(1);
      expect(r.stderr).toContain(kafan.id);
    }
  });
});

describe("RC-N3: keine Rechtsaussage zum Bundesland im Formular", () => {
  const satz = "Die Regeln hängen vom Bundesland ab, in dem jemand stirbt bzw. bestattet wird. Meist ist das der Wohnort.";
  it("der Satz steht gesperrt im Register; das Formular zeigt nur den Bedienhinweis", () => {
    const x = ERBRECHT_INHALTE.find((y) => y.id === "hinweis.bestattung-bundesland")!;
    expect(x.text).toBe(satz);
    expect(x.fachgebiete).toEqual(["recht"]);
    expect(x.freigabe.aktiv).toBe(false);
    const editor = lies("src/components/vorsorge/burial-decision-editor.tsx");
    expect(editor).not.toContain("hängen vom Bundesland ab");
    expect(editor).toContain("Bundesland wählen, damit die passenden Unterlagen erscheinen.");
  });
});

describe("RC-N6: Teilfreigabe und Kennzeichnung freigegebener Inhalte", () => {
  const ziel = { kind: "germany", bundesland: "BW" } as const;
  const alleBW = filterChecklist(CHECKLIST_ENTRIES, ziel).entries;
  const nurEine = { ...F, eintraege: { [b.checklisteId(alleBW[0])]: EINTRAEGE_FREIGEGEBEN[b.checklisteId(alleBW[0])] } };

  it("unvollständige Liste ist als unvollständig gekennzeichnet, vollständige nicht", () => {
    const teil = b.checklisteAntwort(ziel, nurEine) as ChecklistResult & { preview: true };
    expect(teil.entries).toHaveLength(1);
    expect(teil.unvollstaendig).toBe(true);
    expect(teil.missing).toContain(CHECKLIST_INCOMPLETE);
    const voll = b.checklisteAntwort(ziel, F) as ChecklistResult;
    expect(voll.entries).toHaveLength(alleBW.length);
    expect(voll.unvollstaendig).toBe(false);
    expect(voll.missing).not.toContain(CHECKLIST_INCOMPLETE);
    // nothing released for this target, something elsewhere: empty and marked
    const fremd = b.checklisteAntwort({ kind: "germany", bundesland: "BY" }, { ...F, eintraege: { [b.checklisteId(CHECKLIST_ENTRIES.find((e) => e.gilt_fuer === "ueberfuehrung")!)]: EINTRAEGE_FREIGEGEBEN[b.checklisteId(CHECKLIST_ENTRIES.find((e) => e.gilt_fuer === "ueberfuehrung")!)] } }) as ChecklistResult;
    expect(fremd.entries).toEqual([]);
    expect(fremd.missing).toContain(CHECKLIST_INCOMPLETE);
  });

  it("Formular: freigegebene Liste ohne UNGEPRÜFT, mit Hinweis auf die Lücke", async () => {
    const antwort = b.checklisteAntwort(ziel, nurEine);
    vi.stubGlobal("fetch", async () => Response.json(antwort));
    render(<BurialChecklist label="Test" target={ziel} />);
    await waitFor(() => expect(screen.getAllByTestId("burial-checklist-entry")).toHaveLength(1));
    const text = screen.getByTestId("burial-checklist").textContent!;
    expect(text).not.toMatch(/ungeprüft/i);
    expect(text).toContain(CHECKLIST_INCOMPLETE);
    expect(screen.getByTestId("burial-checklist-unverified").textContent).toMatch(/^freigegeben/);
  });

  it("Druck, Schreibvorlagen und Regelkästen: freigegeben ohne Entwurfsmarke; ohne Freigabemerkmal bleibt sie", async () => {
    expect(checklistEntryDetail(alleBW[0], true)).not.toMatch(/ungeprüft/i);
    expect(checklistEntryDetail(alleBW[0])).toContain("ungeprüft");
    const v = b.vorlagenAntwort(F) as unknown as LetterTemplateSet;
    expect(v.freigegeben).toBe(true);
    expect(v.status).not.toMatch(/ungeprüft/i);
    expect(LETTER_TEMPLATE_SET.status).toMatch(/UNGEPRÜFT/);
    vi.stubGlobal("fetch", async () => Response.json(b.regelnAntwort(F)));
    render(<RuleInfo title="Ghusl" set="ghusl" testId="g" />);
    await waitFor(() => expect(screen.getByTestId("g-review").textContent).toBe("Zur Orientierung, keine Fatwa."));
  });
});

describe("RC-N4/RC-N7: Bundle-Prüfskript", () => {
  const lauf = (dateien: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), "bundle-n4-"));
    for (const d of ["static", "server/app", "public"]) mkdirSync(path.join(dir, d), { recursive: true });
    for (const [name, inhalt] of Object.entries(dateien)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), inhalt);
    }
    return spawnSync("node", ["scripts/check-erbrecht-bundle.mjs", "--public", path.join(dir, "public"), dir], { cwd: ROOT, encoding: "utf8" });
  };

  it.each([
    ["geschütztes Leerzeichen im Normzitat", "static/a.js", 'x="§ 2087 BGB"'],
    ["schmales Leerzeichen als Escape", "static/a.js", 'x="§\\u202f2087 BGB"'],
    ["weiches Trennzeichen", "static/a.js", 'x="Ein unge­borenes Kind kann erben."'],
    ["Zeilenumbruch und mehrere Leerzeichen", "server/app/s.html", "<p>Ein ungeborenes\n   Kind  kann erben.</p>"],
    ["Zeilenumbruch als Escape", "static/a.js", 'x="Ein ungeborenes\\nKind kann erben."'],
    ["Großschreibung", "static/a.js", 'x="EIN UNGEBORENES KIND KANN ERBEN."'],
    ["doppelt escapter Umlaut", "server/app/s.rsc", 'x="M\\\\u00f6glicher Konflikt mit festen Erbanteilen"'],
    ["seltene Entity", "server/app/s.html", "<p>Ein ungeborenes&thinsp;Kind kann erben.</p>"],
    ["public/", "public/info.html", "<p>Ein ungeborenes Kind kann erben.</p>"],
    ["public/ SVG", "public/bild.svg", "<svg><text>§ 2087 BGB</text></svg>"],
    ["server/pages", "server/pages/404.html", "<p>Ein ungeborenes Kind kann erben.</p>"],
  ])("Treffer: %s", (_name, datei, inhalt) => {
    const r = lauf({ [datei]: inhalt });
    expect(r.status, r.stdout + r.stderr).toBe(1);
  });

  it("sauber bleibt sauber; fehlendes public-Verzeichnis bricht ab", () => {
    expect(lauf({ "static/a.js": 'x="§ 20870 BGB"', "server/pages/_app.js": 'x="Ein ungeborenes Kind kann erben."' }).status).toBe(0);
    expect(spawnSync("node", ["scripts/check-erbrecht-bundle.mjs", "--public", "/nicht/vorhanden", "/nicht/vorhanden"], { cwd: ROOT }).status).toBe(2);
  });

  it("Preflight: eine auskommentierte Dockerfile-Zeile genügt nicht", () => {
    const muster = lies("scripts/deploy-preflight.sh").match(/grep -qE '([^']+)' Dockerfile/)![1];
    const grep = (zeile: string) => spawnSync("grep", ["-qE", muster], { input: zeile }).status;
    expect(grep("RUN node scripts/check-erbrecht-bundle.mjs .next\n")).toBe(0);
    expect(grep("# RUN node scripts/check-erbrecht-bundle.mjs .next\n")).toBe(1);
    expect(spawnSync("grep", ["-qE", muster, "Dockerfile"], { cwd: ROOT }).status).toBe(0);
  });

  it("nur die zwei begründeten Ausnahmezeilen", async () => {
    const { NEUTRALE_ZEILEN } = await import("../../scripts/check-erbrecht-bundle.mjs");
    expect([...(NEUTRALE_ZEILEN as Set<string>)]).toEqual(["offen – beim Konsulat/Bestatter erfragen", "Angehörige, Bestatter"]);
    expect(lies("src/lib/vorsorge/burial-decision.ts")).toContain("Angehörige, Bestatter und Behörden");
  });
});

describe("RC-N5: Extraktor", () => {
  const texte = async (code: string, nur: string | null = null) => {
    const { extrahiereTexte } = await import("../../scripts/testing/erbrecht-texte.mjs");
    return extrahiereTexte(code, { datei: "x.tsx", nur }) as string[];
  };
  const satz = "Der Pflichtteil beträgt immer die Hälfte.";

  it.each(["value", "status", "type", "kind", "section", "area", "subtopicId"])("ganzer Satz unter dem technischen Schlüssel %s", async (k) => {
    expect(await texte(`export const a = { ${k}: "${satz}" };`)).toContain(satz);
  });
  it.each(["name", "id", "pattern", "form", "value"])("ganzer Satz im technischen JSX-Attribut %s", async (k) => {
    expect(await texte(`export const A = () => <input ${k}="${satz}" />;`)).toContain(satz);
  });
  it("technische Werte ohne Leerzeichen und Klassenlisten bleiben außen vor", async () => {
    expect(await texte(`export const A = () => <input className="text-sm font-bold" name="betrag" value="ja" />; const o = { status: "offen" };`)).toEqual([]);
  });
  it("klein geschriebener Satz mit Doppelpunkt an sichtbarer Stelle", async () => {
    expect(await texte(`export const a = { label: "achtung: das erbe ist halb" };`)).toContain("achtung: das erbe ist halb");
  });
  it("datei#Name folgt Verweisen auf Konstanten derselben Datei", async () => {
    expect(await texte(`const INNEN = "${satz}"; const MITTE = { text: INNEN }; const ANDERE = "Nicht verwiesen."; export function Teil() { return MITTE.text; }`, "Teil")).toEqual([satz]);
  });
  it("Texte ohne Buchstaben: Paragraf und Bruch", async () => {
    expect(await texte(`export const A = () => <p title="§ 2303">1/3 : 2/3</p>;`)).toEqual(["1/3 : 2/3", "§ 2303"]);
  });
  it("jedes importierte Textmodul ist Kanal oder steht begründet in NICHT_KANAL", async () => {
    const { importeOhneKanal, NICHT_KANAL, KANAELE } = await import("../../scripts/testing/erbrecht-texte.mjs");
    expect(Object.keys(importeOhneKanal()).filter((f) => !(f in (NICHT_KANAL as object)))).toEqual([]);
    for (const k of ["src/lib/vorsorge/medical-wishes.ts", "src/lib/modules/config.ts", "src/lib/vorsorge/documents.ts", "src/lib/vorsorge/labels.ts", "src/components/print/asset-print-view.tsx"]) expect(KANAELE).toContain(k);
  });
  it("nichts steht mehr zur Entscheidung offen", () => {
    expect(json("src/__tests__/fixtures/erbrecht-texte-neutral.json").zurEntscheidung).toEqual({});
  });
});

describe("Nebenbefund: keine Normzitate im Client der Partnervorschau", () => {
  it("weder BRAO noch BNotO noch Paragrafenzeichen", () => {
    expect(lies("src/components/partner/partner-platform-preview.tsx")).not.toMatch(/BRAO|BNotO|§/);
  });
});

describe("Koordinator-Restpunkt 1: Rechtssätze der Behandlungswünsche gesperrt", () => {
  const alt = {
    "hinweis.behandlungswuensche-verbindlich": "Du hältst hier deine Wünsche fest. Das ist keine Patientenverfügung. Damit ein Wunsch verbindlich wird, brauchst du eine schriftliche Patientenverfügung; sprich dafür mit deiner Ärztin oder deinem Arzt und lass dich bei Bedarf rechtlich beraten.",
    "hinweis.behandlungswuensche-paket": "Die Wünsche zur Behandlung sind keine Patientenverfügung. Rechtlich gilt nur eine schriftliche Patientenverfügung.",
  };
  it("Originalwortlaut gesperrt im Register (recht und medizin, mit Geltungsbereich)", async () => {
    const { HINWEIS_GELTUNG } = await import("../../scripts/release-geltung.mjs");
    for (const [id, text] of Object.entries(alt)) {
      const x = ERBRECHT_INHALTE.find((y) => y.id === id)!;
      expect(x.text).toBe(text);
      expect(x.fachgebiete).toEqual(["medizin", "recht"]);
      expect(x.geltung).toEqual((HINWEIS_GELTUNG as Record<string, unknown>)[id]);
      expect(x.freigabe.aktiv).toBe(false);
      // fail-closed: without scope nothing is released
      const ohne = { ...x, geltung: undefined };
      expect(inhaltFreigegeben(ohne, ALLE_FACHGEBIETE, { [id]: { ...(EINTRAEGE_FREIGEGEBEN[id] as object), hash: erbrechtInhaltHash(ohne) } })).toBe(false);
    }
  });
  it("Client: nur Funktionsbeschreibung und Bedienhinweis, auch in Druck und Notfallpaket (gleiche Konstanten)", () => {
    expect(MEDICAL_PACKAGE_NOTE).toBe("Die Wünsche zur Behandlung sind keine Patientenverfügung.");
    expect(MEDICAL_WISHES_NOTE).toContain("Das ist keine Patientenverfügung.");
    expect(`${MEDICAL_WISHES_NOTE} ${MEDICAL_PACKAGE_NOTE}`).not.toMatch(/verbindlich|Rechtlich gilt|schriftlich/);
    for (const f of ["src/lib/vorsorge/medical-wishes.ts", "src/lib/documents/model.ts", "src/lib/vorsorge/emergency-package.ts"]) {
      expect(lies(f), f).not.toMatch(/Damit ein Wunsch verbindlich wird|Rechtlich gilt nur/);
    }
  });
});

describe("RC-N6 (Rest): teilweise freigegebene Regelkästen sind als unvollständig gekennzeichnet", () => {
  const teil = { ...F, entries: regelEintraegeFreigegeben().map((e) => (e.id === "form:rule-texts:GHUSL_RULES.2" ? { ...e, aktiv: false } : e)) };

  it("Server nennt genau die unvollständigen Kästen", () => {
    expect((b.regelnAntwort(teil) as { unvollstaendig: string[] }).unvollstaendig).toEqual(["ghusl"]);
    expect((b.regelnAntwort(F) as { unvollstaendig: string[] }).unvollstaendig).toEqual([]);
  });

  it("Anzeige: Hinweis nur im unvollständigen Kasten", async () => {
    vi.stubGlobal("fetch", async () => Response.json(b.regelnAntwort(teil)));
    render(<><RuleInfo title="Ghusl" set="ghusl" testId="g" /><RuleInfo title="Kafan" set="kafan" testId="k" /></>);
    await waitFor(() => expect(screen.getByTestId("g-incomplete").textContent).toBe(RULES_INCOMPLETE));
    expect(screen.queryByTestId("k-incomplete")).toBeNull();
  });
});

describe("Koordinator-Restpunkt 3: weitere Behauptungen gesperrt", () => {
  it.each([
    ["hinweis.ueberfuehrung-dauer-kosten", "src/lib/vorsorge/burial-decision.ts", "Eine Überführung dauert meist mehrere Tage und kostet deutlich mehr."],
    ["hinweis.dokumente-rechtsform", "src/lib/documents/model.ts", "Diese Dokumente wirken nur in ihrer eigenen rechtlichen Form."],
    ["hinweis.bestatter-fristen", "src/lib/documents/model.ts", "Der Bestatter hilft in der Regel bei Fristen und Unterlagen."],
  ])("%s: wortgleich gesperrt im Register, nicht mehr im Client", async (id, datei, satz) => {
    const { HINWEIS_GELTUNG } = await import("../../scripts/release-geltung.mjs");
    const x = ERBRECHT_INHALTE.find((y) => y.id === id)!;
    expect(x.text).toBe(satz);
    expect(x.geltung).toEqual((HINWEIS_GELTUNG as Record<string, unknown>)[id]);
    expect(x.freigabe.aktiv).toBe(false);
    expect(lies(datei)).not.toContain(satz);
  });
});
