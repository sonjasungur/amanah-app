import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  ERBRECHT_ERSATZTEXT,
  ERBRECHT_INHALTE,
  ampelTexte,
  erbrechtText,
  erbrechtTextOderNull,
  fachgebieteFreigegeben,
  vorbereitungHinweise,
} from "@/lib/release/erbrecht-freigabe";
import { FACHGEBIETE } from "@/lib/release/release-list";
import { erbrechnerFreigegeben, faraidRegelwerkStatus, modellrechnungAntwort } from "@/lib/inheritance/modellrechnung";
import { SUNNI_NUCLEAR_FAMILY_V1, type FaraidCaseInput } from "@/lib/inheritance";
import { POST } from "@/app/api/testament/modellrechnung/route";
import { TestamentVorbereitung } from "@/app/dashboard/testament/vorbereitung/vorbereitung-client";
import { translations } from "@/lib/i18n/translations";
import { enforceAiSafety } from "@/lib/ai/safety";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { PREPARATION_STEPS } from "@/lib/testament/steps";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { I18nProvider } from "@/lib/i18n/context";
import { FREIGEGEBEN } from "./helpers/erbrecht-freigabe";

/**
 * Owner 02.12.2026 (Strang D): subject-area release lock for unreviewed inheritance content, enforced on the server,
 * fail-closed. Inventory of the channels and the evidence: docs/qa/produktion-20261125/ap21-rechtsgrundlagen (report).
 */
const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const REVIEWED = { ...SUNNI_NUCLEAR_FAMILY_V1, reviewStatus: "scholar_reviewed" as const, reviewedBy: "Prüfgremium Test", reviewedAt: "2030-01-01" };

const NEGATIV: [string, unknown][] = [
  ["fehlt (undefined)", undefined],
  ["null", null],
  ["leeres Objekt", {}],
  ["Array statt Objekt", ["religion", "recht"]],
  ["Text statt Wahrheitswert", { religion: "true", medizin: "true", recht: "true" }],
  ["1 statt true", { religion: 1, medizin: 1, recht: 1 }],
  ["ausgeliefert (alles false)", FACHGEBIETE],
];

describe("Fachgebietsfreigabe: fail-closed", () => {
  it("die ausgelieferte Freigabeliste (Strang C) gibt kein Fachgebiet frei", () => {
    expect(FACHGEBIETE).toEqual({ religion: false, medizin: false, recht: false });
  });

  it.each(NEGATIV)("fehlende oder ungültige Freigabe (%s) gibt nichts frei", (_name, areas) => {
    expect(fachgebieteFreigegeben(["recht"], areas)).toBe(false);
    expect(fachgebieteFreigegeben(["religion"], areas)).toBe(false);
    for (const x of ERBRECHT_INHALTE) {
      expect(erbrechtTextOderNull(x.id, areas)).toBeNull();
      expect(erbrechtText(x.id, areas)).toBe(ERBRECHT_ERSATZTEXT);
    }
    expect(ampelTexte({ flag: true, areas })).toBeNull();
    expect(erbrechnerFreigegeben({ ruleSet: REVIEWED, featureEnabled: true, areas })).toBe(false);
  });

  it("falsches Fachgebiet: religion gibt keinen Rechtstext frei, recht keinen religiösen, medizin keinen von beiden", () => {
    const nurReligion = { religion: true, medizin: false, recht: false };
    const nurRecht = { religion: false, medizin: false, recht: true };
    const nurMedizin = { religion: false, medizin: true, recht: false };
    expect(erbrechtTextOderNull("norm.pflichtteil", nurReligion)).toBeNull();
    expect(erbrechtTextOderNull("schritt.gender", nurRecht)).toBeNull();
    expect(erbrechtTextOderNull("ampel.text.toechter", nurReligion)).toBeNull();
    expect(erbrechtTextOderNull("ampel.text.toechter", nurRecht)).toBeNull();
    for (const x of ERBRECHT_INHALTE) expect(erbrechtTextOderNull(x.id, nurMedizin)).toBeNull();
    expect(erbrechnerFreigegeben({ ruleSet: REVIEWED, featureEnabled: true, areas: nurReligion })).toBe(false);
    expect(erbrechnerFreigegeben({ ruleSet: REVIEWED, featureEnabled: true, areas: nurRecht })).toBe(false);
  });

  it("unbekanntes Fachgebiet oder unbekannte Text-id geben nichts frei; leere Liste braucht alle drei", () => {
    expect(fachgebieteFreigegeben(["recht", "steuer"], { religion: true, medizin: true, recht: true, steuer: true })).toBe(false);
    expect(erbrechtTextOderNull("gibt.es.nicht", { religion: true, medizin: true, recht: true })).toBeNull();
    expect(fachgebieteFreigegeben([], FREIGEGEBEN)).toBe(false);
    expect(fachgebieteFreigegeben([], { religion: true, medizin: true, recht: true })).toBe(true);
  });

  it("korrekt freigegeben: jedes Fachgebiet eines Textes freigegeben → der Text geht aus", () => {
    for (const x of ERBRECHT_INHALTE) expect(erbrechtText(x.id, FREIGEGEBEN)).toBe(x.text);
    expect(erbrechtTextOderNull("norm.pflichtteil", { religion: false, medizin: false, recht: true })).toBe("§§ 2303 ff. BGB");
    expect(erbrechtTextOderNull("schritt.gender", { religion: true, medizin: false, recht: false })).toContain("Erbanteile");
  });
});

describe("Register der gesperrten Inhalte", () => {
  it("jede id ist eindeutig, jedes Fachgebiet ist religion oder recht (getrennt), nie leer", () => {
    const ids = ERBRECHT_INHALTE.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of ERBRECHT_INHALTE) {
      expect(x.fachgebiete.length, x.id).toBeGreaterThan(0);
      for (const f of x.fachgebiete) expect(["religion", "recht"], x.id).toContain(f);
      expect(x.text.trim().length, x.id).toBeGreaterThan(0);
    }
  });

  it("religiöse Begriffe tragen religion, rechtliche Begriffe tragen recht (Marke darf breiter sein, nie enger)", () => {
    const RELIGION = /islam|Farāʾiḍ|Waṣiyya|Erbanteil|Gelehrt|Imam|Sadaqa/i;
    const RECHT = /§|BGB|EuErbVO|Erbrechtsverordnung|deutsch|Recht|Pflichtteil|Notar|Anwalt|wirksam|formgültig|Testament|Staatsvertr|Gesellschaftsvertrag|Erbschaftsteuer/i;
    for (const x of ERBRECHT_INHALTE) {
      if (RELIGION.test(x.text)) expect(x.fachgebiete, x.id).toContain("religion");
      if (RECHT.test(x.text)) expect(x.fachgebiete, x.id).toContain("recht");
    }
  });

  it("deckt alle Kanäle des Inventars ab", () => {
    const kanaele = new Set(ERBRECHT_INHALTE.map((x) => x.kanal));
    expect([...kanaele].sort()).toEqual(["anwaltsfragen-normen", "testament-ampel", "testament-vorbereitung", "testament-vorbereitung-hilfe"]);
    const normen = buildAllNormIds();
    for (const id of normen) expect(ERBRECHT_INHALTE.some((x) => x.id === `norm.${id}`), id).toBe(true);
  });
});

/** Every norm id lawyer-questions.ts can produce (read from the source, so a new question needs a register entry). */
function buildAllNormIds(): string[] {
  const src = readFileSync(path.join(SRC, "lib", "testament", "lawyer-questions.ts"), "utf8");
  const ids = new Set<string>();
  for (const m of src.matchAll(/\bid: "([a-z-]+)"/g)) ids.add(m[1]);
  for (const m of src.matchAll(/\bnormId: "([a-z-]+)"/g)) ids.add(m[1]);
  return [...ids];
}

function dateien(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "generated" || name === "__tests__") return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return dateien(p);
    return /\.(ts|tsx|js|jsx|mjs|json)$/.test(name) ? [p] : [];
  });
}

describe("Wächter: Ausgabekanäle", () => {
  const REGISTER = path.join(SRC, "lib", "release", "erbrecht-inhalte.json");

  it("kein gesperrter Text steht außerhalb des Registers im Quelltext (Browser-Bundle, API, Dokumente, Übersetzungen)", () => {
    const treffer: string[] = [];
    const quellen = dateien(SRC).filter((f) => f !== REGISTER);
    const inhalt = new Map(quellen.map((f) => [f, readFileSync(f, "utf8")]));
    for (const x of ERBRECHT_INHALTE) {
      // Short labels (e.g. "Klärungsbedarf") are ordinary words elsewhere; the check covers texts with a statement.
      if (x.text.length < 20) continue;
      for (const [f, code] of inhalt) if (code.includes(x.text)) treffer.push(`${path.relative(ROOT, f)}: ${x.id}`);
    }
    expect(treffer).toEqual([]);
  });

  /**
   * Strang-D channels that reach the browser: no string literal with an inheritance statement, except the listed
   * neutral ones (questions to ask, answer options, a refusal). The knowledge centre and help texts are released by
   * Strang C (fast/c, isReleased per text) and are not scanned here.
   */
  const KANAELE = [
    "app/dashboard/testament", "components/testament", "lib/testament", "lib/domain", "lib/ai", "lib/documents", "lib/export",
    "lib/modules", "lib/i18n", "components/documents", "components/print", "lib/guided-flow", "lib/check", "components/check",
    "lib/history", "lib/utils", "lib/plan", "lib/flags",
  ];
  const AUSSAGE = /Drittel|1\/3|Pflichtteil|Pflicht-Erb|Erbanteil|Erbteil|Farāʾiḍ|Erbhindernis|§|\bBGB\b|EuErbVO|Erbrechtsverordnung|ordre public|Zugewinn|kann erben|\berbt\b|erben nicht|feste[n]? Anteil|Erbgrundsätz|Erbfolge/i;
  const NEUTRAL: { datei: string; beginn: string; grund: string }[] = [
    { datei: "src/lib/testament/lawyer-questions.ts", beginn: "Welche Pflichtteilsansprüche könnten", grund: "Frage an Anwalt/Notar, keine Aussage" },
    { datei: "src/lib/testament/lawyer-questions.ts", beginn: "Wie wirkt sich unser Güterstand auf den Erbteil", grund: "Frage an Anwalt/Notar, keine Aussage" },
    { datei: "src/lib/testament/lawyer-questions.ts", beginn: "Gilt für mich ein Staatsvertrag mit", grund: "Frage an Anwalt/Notar (Formulierung: Bericht, Restrisiko)" },
    { datei: "src/lib/testament/steps.ts", beginn: "Zugewinngemeinschaft (kein Ehevertrag)", grund: "Antwortoption, keine Aussage" },
    { datei: "src/lib/testament/steps.ts", beginn: "Möchtest du, dass dein Nachlass nach islamischen Erbgrundsätzen", grund: "Frage an die Person" },
    { datei: "src/lib/ai/safety.ts", beginn: "${BLOCKED_REDIRECT}\\n\\nErbanteile werden hier nicht berechnet", grund: "Ablehnung ohne Aussage" },
  ];

  it("Strang-D-Kanäle enthalten keine erbrechtliche Aussage außer den gelisteten neutralen Fragen/Optionen", () => {
    const funde: string[] = [];
    for (const k of KANAELE) {
      const dir = path.join(SRC, k);
      if (!existsSync(dir)) continue;
      for (const f of dateien(dir).filter((x) => /\.tsx?$/.test(x))) {
        const rel = path.relative(ROOT, f);
        const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
        for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]+)</g)) {
          const t = m[1] ?? m[2] ?? m[3] ?? "";
          if (!AUSSAGE.test(t) || /^[\w./@-]+$/.test(t)) continue;
          if (NEUTRAL.some((n) => n.datei === rel && t.startsWith(n.beginn))) continue;
          funde.push(`${rel}: ${t.slice(0, 100)}`);
        }
      }
    }
    expect(funde).toEqual([]);
  });

  it("Übersetzungen (de, en, tr, ar, bs, sq) enthalten keine erbrechtlichen Aussagen", () => {
    const SPRACHEN = /Drittel|1\/3|Pflichtteil|Erbanteil|Erbteil|Farāʾiḍ|fara[ʾ']?id|§|BGB|EuErbVO|one[- ]third|forced heirship|inheritance share|üçte bir|miras pay|saklı pay|trećin|nasljedni dio|një e treta|pjesë trashëgimie|ثلث|فرائض|الفرائض|حصة الميراث/i;
    const funde: string[] = [];
    for (const [sprache, werte] of Object.entries(translations)) {
      for (const [k, v] of Object.entries(werte as Record<string, string>)) if (SPRACHEN.test(v)) funde.push(`${sprache}.${k}: ${v}`);
    }
    expect(Object.keys(translations).sort()).toEqual(["ar", "bs", "de", "en", "sq", "tr"]);
    expect(funde).toEqual([]);
  });

  it("Assistent (API-Antwort): eine Erbanteilsfrage bekommt eine neutrale Ablehnung ohne Verweis auf gesperrte Hinweise", () => {
    const r = enforceAiSafety("Wie viel erbt meine Tochter?");
    expect(r.allowed).toBe(false);
    expect(r.redirectMessage).toContain("nicht berechnet");
    expect(r.redirectMessage).not.toMatch(/Orientierungs-Check|Drittel|1\/3|Pflichtteil/);
  });

  it("Testament-Vorbereitung: Hilfetexte mit Aussage stehen nicht in steps.ts, sondern kommen vom Server", () => {
    const h = vorbereitungHinweise({ regelwerkFreigegeben: false });
    for (const id of Object.keys(h.schrittHilfe)) {
      expect(PREPARATION_STEPS.find((s) => s.id === id), id).toBeTruthy();
      expect(PREPARATION_STEPS.find((s) => s.id === id)!.help, id).toBeUndefined();
      expect(h.schrittHilfe[id]).toBe(ERBRECHT_ERSATZTEXT);
    }
    expect(h.normen).toEqual({});
    expect(h.normenErsatz).toBe(ERBRECHT_ERSATZTEXT);
    expect(h.prozentHinweis).toBe(ERBRECHT_ERSATZTEXT);
    expect(h.gelehrtenfrage).toBeNull();
  });
});

const INPUT: FaraidCaseInput = {
  deceasedGender: "male", wives: 1, husband: false, sons: 1, daughters: 1, father: false, mother: false, siblings: 0,
  grandparents: false, sonsChildren: false, differentReligionHeirs: false, nonBiologicalChildren: false, otherSpecialCircumstances: false,
};

describe("Erbrechner: Serverschnittstelle, nach ordnungsgemäßer Freigabe aktivierbar", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("heute gesperrt: ausgeliefertes Regelwerk ungeprüft, Freigabeliste false → 403, Eingabe wird nicht gelesen", () => {
    expect(faraidRegelwerkStatus().freigegeben).toBe(false);
    expect(modellrechnungAntwort(INPUT)).toEqual({ status: 403, body: { gesperrt: true } });
    expect(modellrechnungAntwort(INPUT, { featureEnabled: true, areas: FREIGEGEBEN })).toEqual({ status: 403, body: { gesperrt: true } });
    expect(modellrechnungAntwort(INPUT, { ruleSet: REVIEWED, featureEnabled: false, areas: FREIGEGEBEN }).status).toBe(403);
    expect(modellrechnungAntwort(INPUT, { ruleSet: { ...REVIEWED, reviewedBy: " " }, featureEnabled: true, areas: FREIGEGEBEN }).status).toBe(403);
    expect(modellrechnungAntwort("kaputt", { ruleSet: REVIEWED, featureEnabled: true }).status).toBe(403);
  });

  it("die Route antwortet ohne Freigabe 403 {gesperrt:true}, auch mit eingeschaltetem Schalter", async () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    const res = await POST(new Request("http://localhost/api/testament/modellrechnung", { method: "POST", body: JSON.stringify(INPUT) }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ gesperrt: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("simulierte Freigabe (geprüftes Regelwerk + Schalter + religion und recht): Ergebnis vom Server", () => {
    const opts = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
    expect(erbrechnerFreigegeben(opts)).toBe(true);
    expect(faraidRegelwerkStatus(opts)).toEqual({ id: REVIEWED.id, version: REVIEWED.version, freigegeben: true });
    const a = modellrechnungAntwort(INPUT, opts);
    expect(a.status).toBe(200);
    if (a.status !== 200 || a.body.status !== "calculated") throw new Error("nicht berechnet");
    expect(a.body.anteile.map((x) => `${x.label} ${x.gesamt}`)).toEqual(["Ehefrau 1/8", "Söhne 7/12", "Töchter 7/24"]);
    expect(a.body.regelwerk.reviewedBy).toBe("Prüfgremium Test");
    expect(modellrechnungAntwort({ ...INPUT, sons: -1 }, opts).status).toBe(400);
    expect(modellrechnungAntwort({ ...INPUT, extra: true }, opts).status).toBe(400);
    expect(modellrechnungAntwort({ ...INPUT, wives: 2 }, opts)).toMatchObject({ status: 200, body: { status: "blocked" } });
  });

  it("die Seite ruft das Ergebnis nach der Freigabe über die Serverschnittstelle ab (Client ohne Rechenlogik)", async () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    const opts = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
    const antwort = modellrechnungAntwort(INPUT, opts);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(antwort.body), { status: antwort.status }));
    vi.stubGlobal("fetch", fetchMock);
    const data = structuredClone(defaultAmanahData);
    data.inheritanceProfile = { ...data.inheritanceProfile, married: true, spouseAlive: true, sons: 1, daughters: 1, parentsAlive: false, siblings: false, stepchildren: false, fosterChildren: false };
    Object.assign(data.testamentPreparation.islamicModel, {
      wantsIslamicDistribution: "ja", ownGender: "male", hasChildren: "ja", fatherAlive: "nein", motherAlive: "nein", grandparentsAlive: "nein",
      grandchildrenViaDeceasedSon: "nein", halfSiblings: "nein", adoptedChildren: "nein", moreThanOneSpouse: "nein", otherRelatives: "nein",
      expectedChild: "nein", unclearParentage: "nein", missingRelative: "nein", otherSpecialCircumstances: "nein",
    });
    data.testamentPreparation.legalFacts.maritalStatus = "verheiratet";
    data.testamentPreparation.legalFacts.differentReligionRelatives = "nein";
    data.testamentPreparation.currentStep = PREPARATION_STEPS.length;
    useAmanahStore.setState({ ...data });
    render(
      <I18nProvider>
        <TestamentVorbereitung regelwerk={faraidRegelwerkStatus(opts)} hinweise={vorbereitungHinweise({ regelwerkFreigegeben: true, areas: FREIGEGEBEN })} />
      </I18nProvider>,
    );
    const knopf = screen.queryByTestId("faraid-request");
    if (!knopf) throw new Error(`keine Modellrechnung angeboten: ${screen.getByTestId("preparation-islamic-model").textContent}`);
    fireEvent.click(knopf);
    await waitFor(() => expect(screen.getByTestId("faraid-model-result").textContent).toContain("Söhne"));
    expect(fetchMock).toHaveBeenCalledWith("/api/testament/modellrechnung", expect.objectContaining({ method: "POST" }));
    expect(screen.getByTestId("preparation-lawyer-questions").textContent).toContain("§§");
    expect(screen.queryByTestId("lawyer-norms-locked")).toBeNull();
    vi.unstubAllGlobals();
  });
});
