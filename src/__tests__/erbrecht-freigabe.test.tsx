import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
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
import { MODELLRECHNUNG_LIMIT, erbrechnerFreigegeben, faraidRegelwerkStatus, modellrechnungAnfrage, modellrechnungAntwort, type AnfrageBausteine } from "@/lib/inheritance/modellrechnung";
import { SUNNI_NUCLEAR_FAMILY_V1, type FaraidCaseInput } from "@/lib/inheritance";
import { POST } from "@/app/api/testament/modellrechnung/route";
import { POST as AMPEL_POST } from "@/app/api/testament/ampel/route";
import { ampelAnfrage, ampelFreigegeben, checkInheritance, parseAmpelEingabe } from "@/lib/release/erbrecht-ampel";
import { abrufMeldung } from "@/lib/release/abruf-meldung";
import { TestamentVorbereitung } from "@/app/dashboard/testament/vorbereitung/vorbereitung-client";
import { translations } from "@/lib/i18n/translations";
import { enforceAiSafety } from "@/lib/ai/safety";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { PREPARATION_STEPS } from "@/lib/testament/steps";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { I18nProvider } from "@/lib/i18n/context";
import { EINTRAEGE_FREIGEGEBEN, FREIGEGEBEN, eintrag } from "./helpers/erbrecht-freigabe";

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
    for (const x of ERBRECHT_INHALTE) expect(erbrechtText(x.id, { religion: true, medizin: true, recht: true }, EINTRAEGE_FREIGEGEBEN)).toBe(x.text);
    for (const x of ERBRECHT_INHALTE.filter((y) => !y.fachgebiete.includes("medizin"))) expect(erbrechtText(x.id, FREIGEGEBEN, EINTRAEGE_FREIGEGEBEN)).toBe(x.text);
    expect(erbrechtTextOderNull("norm.pflichtteil", { religion: false, medizin: false, recht: true }, EINTRAEGE_FREIGEGEBEN)).toBe("§§ 2303 ff. BGB");
    expect(erbrechtTextOderNull("schritt.gender", { religion: true, medizin: false, recht: false }, EINTRAEGE_FREIGEGEBEN)).toContain("Erbanteile");
  });
});

describe("Freigabe je Text mit Inhalts-Hash (Härtung Risiko 5)", () => {
  it("ausgeliefert: kein Eintrag aktiv, kein Hash – das Fachgebiet allein gibt keinen Text frei", () => {
    for (const x of ERBRECHT_INHALTE) {
      expect(x.freigabe, x.id).toEqual({ aktiv: false, pruefung: "ausstehend", hash: null, bericht: null, datum: null });
      expect(erbrechtTextOderNull(x.id, { religion: true, medizin: true, recht: true }), x.id).toBeNull();
    }
    expect(ampelTexte({ flag: true, areas: FREIGEGEBEN })).toBeNull();
    const h = vorbereitungHinweise({ regelwerkFreigegeben: true, areas: FREIGEGEBEN });
    expect(h.normen).toEqual({});
    expect(h.gelehrtenfrage).toBeNull();
    expect(h.prozentHinweis).toBe(ERBRECHT_ERSATZTEXT);
  });

  it.each([
    ["inaktiv", { ...eintrag("norm.pflichtteil"), aktiv: false }],
    ["Prüfung ausstehend", { ...eintrag("norm.pflichtteil"), pruefung: "ausstehend" }],
    ["falscher Hash", { ...eintrag("norm.pflichtteil"), hash: "0".repeat(32) }],
    ["Hash eines geänderten Textes", eintrag("norm.pflichtteil", "§§ 2303 ff. BGB (geändert)")],
    ["Hash eines anderen Eintrags", { ...eintrag("norm.form") }],
    ["Hash mit anderen Fachgebieten (AB-6)", eintrag("norm.pflichtteil", undefined, ["religion", "recht"])],
    ["ohne Bericht", { ...eintrag("norm.pflichtteil"), bericht: " " }],
    ["ohne Datum", { ...eintrag("norm.pflichtteil"), datum: null }],
    ["aktiv als Text", { ...eintrag("norm.pflichtteil"), aktiv: "true" }],
    ["kein Objekt", "freigegeben"],
  ])("ungültiger Eintrag (%s) gibt nichts frei, auch mit freigegebenem Fachgebiet", (_name, f) => {
    expect(erbrechtTextOderNull("norm.pflichtteil", FREIGEGEBEN, { "norm.pflichtteil": f })).toBeNull();
  });

  it("recht gibt nicht pauschal alle Normzuordnungen frei: nur die einzeln freigegebene geht aus", () => {
    const h = vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN, eintraege: { "norm.form": eintrag("norm.form") } });
    expect(h.normen).toEqual({ form: "§§ 2231, 2232, 2247 BGB" });
    expect(h.normenErsatz).toBe(ERBRECHT_ERSATZTEXT);
    const alle = vorbereitungHinweise({ regelwerkFreigegeben: false, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN });
    expect(Object.keys(alle.normen)).toHaveLength(24);
    expect(alle.normenErsatz).toBeNull();
  });

  it("Eintrag freigegeben, Fachgebiet nicht: gesperrt (beide Bedingungen nötig)", () => {
    expect(erbrechtTextOderNull("norm.form", { religion: true, medizin: false, recht: false }, { "norm.form": eintrag("norm.form") })).toBeNull();
    expect(erbrechtTextOderNull("norm.form", { religion: false, medizin: false, recht: true }, { "norm.form": eintrag("norm.form") })).toBe("§§ 2231, 2232, 2247 BGB");
  });

  it("die Ampel braucht jeden ihrer Texte einzeln freigegeben", () => {
    const ohneEinen = { ...EINTRAEGE_FREIGEGEBEN, "ampel.text.grunddaten": { ...eintrag("ampel.text.grunddaten"), aktiv: false } };
    expect(ampelTexte({ flag: true, areas: FREIGEGEBEN, eintraege: ohneEinen })).toBeNull();
    expect(ampelTexte({ flag: true, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN })).not.toBeNull();
    expect(ampelTexte({ flag: false, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN })).toBeNull();
  });
});

describe("Register der gesperrten Inhalte", () => {
  it("jede id ist eindeutig, jedes Fachgebiet ist religion oder recht (getrennt; medizin nur bei B-Inhalten), nie leer", () => {
    const ids = ERBRECHT_INHALTE.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of ERBRECHT_INHALTE) {
      expect(x.fachgebiete.length, x.id).toBeGreaterThan(0);
      const b = ["bestattung-checklisten", "digitaler-nachlass-vorlagen", "vorsorge-hinweise"].includes(x.kanal);
      for (const f of x.fachgebiete) expect(b ? ["religion", "medizin", "recht"] : ["religion", "recht"], x.id).toContain(f);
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
    expect([...kanaele].sort()).toEqual(["anwaltsfragen-normen", "bestattung-checklisten", "bestattung-hinweise", "digitaler-nachlass-vorlagen", "dokument-hinweise", "testament-ampel", "testament-vorbereitung", "testament-vorbereitung-hilfe", "vorsorge-hinweise"]);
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

describe("Registervollständigkeit, strukturell (AB-4)", () => {
  it("jeder Text der Testament-/Erbrechtskanäle kommt aus dem Register oder steht in der Liste neutraler Texte", async () => {
    const { unklassifiziert, kanalDateien } = await import("../../scripts/testing/erbrecht-texte.mjs");
    expect(kanalDateien().length).toBeGreaterThan(10);
    expect(unklassifiziert(), "neuer Text: ins Register (fachliche Aussage) oder nach Prüfung in die Neutral-Liste").toEqual([]);
  });

  it("die Liste neutraler Texte enthält keinen Registertext", () => {
    const liste = JSON.parse(readFileSync(path.join(SRC, "__tests__", "fixtures", "erbrecht-texte-neutral.json"), "utf8")).texte as Record<string, string[]>;
    const alle = Object.values(liste).flat();
    for (const x of ERBRECHT_INHALTE) expect(alle.some((t) => t.includes(x.text)), x.id).toBe(false);
  });

  it("der Extraktor (TypeScript-Syntaxbaum) erfasst die von Fable belegten Lücken (RC-M2, Selbsttest)", async () => {
    const { extrahiereTexte } = await import("../../scripts/testing/erbrecht-texte.mjs");
    const code = [
      '"use client";',
      'import x from "@/lib/y";',
      'const a = "Ein neuer Satz."; const b = `Für ${x} gilt ${y ? `innen ${z}` : "z"} etwas.`;',
      'const c = <p className="text-sm mt-2">Gilt (§ 2087 BGB); a=b & c</p>;',
      "const d = <p>Wunsch: {wert} danach</p>;",
      "const e = 'Einfach zitiert'; const f = \"ثلث التركة\"; const g = \"kleiner satz ohne großbuchstaben\";",
      'const h = { label: "ja", value: "nein" }; const u = "http://x.de // kein Kommentar"; const v = "zweiter";',
      'if (s === "verheiratet") {}',
      'const w = <Input aria-label="Frage" placeholder="z. B. Gold" data-testid="foo-bar" />;',
      "// Kommentar mit Satz",
    ].join("\n");
    expect(extrahiereTexte(code)).toEqual(
      ["Ein neuer Satz.", "Einfach zitiert", "Frage", "Für ${} gilt ${} etwas.", "Gilt (§ 2087 BGB); a=b & c", "Wunsch:", "danach", "http://x.de // kein Kommentar", "innen ${}", "ja", "kleiner satz ohne großbuchstaben", "z. B. Gold", "ثلث التركة"].sort(),
    );
  });

  it("ein neuer, nicht eingestufter Text in einem Kanal lässt den Wächter fehlschlagen", async () => {
    const { extrahiereTexte, pruefe } = await import("../../scripts/testing/erbrecht-texte.mjs");
    const liste = JSON.parse(readFileSync(path.join(SRC, "__tests__", "fixtures", "erbrecht-texte-neutral.json"), "utf8")).texte as Record<string, string[]>;
    const datei = "src/lib/testament/steps.ts";
    const code = readFileSync(path.join(ROOT, datei), "utf8");
    expect(pruefe({ [datei]: extrahiereTexte(code, { datei }) }, liste)).toEqual([]);
    const geaendert = code.replace('question: "Hast du schon ein Testament?"', 'question: "Hast du schon ein Testament?", help: "Ein Testament gilt nur handschriftlich."');
    expect(pruefe({ [datei]: extrahiereTexte(geaendert, { datei }) }, liste)).toEqual([`${datei}: Ein Testament gilt nur handschriftlich.`]);
  });

  it("die Kanäle umfassen auch Feldbeschriftungen, Modultexte, Hinweisbox und Rechtsschulen (RC-M2)", async () => {
    const { KANAELE } = await import("../../scripts/testing/erbrecht-texte.mjs");
    expect(KANAELE).toEqual(expect.arrayContaining(["src/lib/modules/fields.ts#inheritanceFields", "src/lib/content/module-texts.ts", "src/components/ui/disclaimer.tsx", "src/lib/vorsorge/janazah-wishes.ts#SCHOOL_LABELS"]));
  });
});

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
    for (const id of Object.keys(h.schrittAussage)) {
      expect(PREPARATION_STEPS.find((s) => s.id === id), id).toBeTruthy();
      // AB-3: a usage hint may stay in the step, the statement itself never.
      const aussage = ERBRECHT_INHALTE.find((x) => x.id === `schritt.${id}`)!.text;
      expect(PREPARATION_STEPS.find((s) => s.id === id)!.help ?? "", id).not.toContain(aussage);
      expect(h.schrittAussage[id]).toBe(ERBRECHT_ERSATZTEXT);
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

  it("Reihenfolge der Route: Sperre (403) vor Login (401) vor Rate-Limit (429) vor Eingabe (400)", async () => {
    const frei = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
    const anfrage = (body: unknown = INPUT) => new Request("http://localhost/api/testament/modellrechnung", { method: "POST", body: JSON.stringify(body) });
    const aufrufe: string[] = [];
    const bausteine = (nutzer: string | null, erlaubt = true): AnfrageBausteine => ({
      nutzer: async () => (aufrufe.push("nutzer"), nutzer),
      rateLimit: (key) => (aufrufe.push(`limit:${key}`), { allowed: erlaubt, retryAfterMs: 1500 }),
    });
    // locked: neither the session nor the limiter is consulted
    expect((await modellrechnungAnfrage(anfrage(), {}, bausteine("u1"))).status).toBe(403);
    expect(aufrufe).toEqual([]);
    expect(await modellrechnungAnfrage(anfrage(), frei, bausteine(null))).toEqual({ status: 401, body: { fehler: "Nicht angemeldet." } });
    expect(aufrufe).toEqual(["nutzer"]);
    expect(await modellrechnungAnfrage(anfrage("kaputt"), frei, bausteine("u1", false))).toMatchObject({ status: 429, retryAfterMs: 1500 });
    expect(aufrufe).toEqual(["nutzer", "nutzer", "limit:modellrechnung:u1"]);
    expect((await modellrechnungAnfrage(anfrage("kaputt"), frei, bausteine("u1"))).status).toBe(400);
    expect(await modellrechnungAnfrage(anfrage(), frei, bausteine("u1"))).toMatchObject({ status: 200, body: { status: "calculated" } });
  });

  it("das vorhandene Rate-Limit greift nach 20 Rechnungen pro Nutzer und Minute", async () => {
    const { resetRateLimits } = await import("@/lib/ai/rate-limit");
    resetRateLimits();
    const { checkRateLimit } = await import("@/lib/ai/rate-limit");
    const frei = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
    const b: AnfrageBausteine = { nutzer: async () => "u-limit", rateLimit: (k) => checkRateLimit(k, MODELLRECHNUNG_LIMIT.max, MODELLRECHNUNG_LIMIT.windowMs) };
    const anfrage = () => new Request("http://localhost/x", { method: "POST", body: JSON.stringify(INPUT) });
    for (let i = 0; i < MODELLRECHNUNG_LIMIT.max; i++) expect((await modellrechnungAnfrage(anfrage(), frei, b)).status).toBe(200);
    expect((await modellrechnungAnfrage(anfrage(), frei, b)).status).toBe(429);
    resetRateLimits();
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
        <TestamentVorbereitung regelwerk={faraidRegelwerkStatus(opts)} hinweise={vorbereitungHinweise({ regelwerkFreigegeben: true, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN })} />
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

describe("Ampel auf dem Server (AB-5) und Meldungen (AB-9)", () => {
  const EINGABE = { desiredWasiyyah: "alles an meinen Sohn", desiredSadaqaJariya: "40", stepchildren: false, nonMuslimRelatives: null, foreignProperty: null, companyGmbH: null };
  const anfrage = (body: unknown = EINGABE) => new Request("http://localhost/api/testament/ampel", { method: "POST", body: JSON.stringify(body) });
  const frei = { flag: true, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN };

  it("Befund: Schwelle und Stichwortregeln liegen nur noch serverseitig (nicht in validation.ts)", () => {
    const v = readFileSync(path.join(SRC, "lib", "domain", "validation.ts"), "utf8");
    expect(v).not.toMatch(/checkInheritance\(|> 33|sadaqa-drittel|ausschlie/);
    expect(checkInheritance(EINGABE)).toEqual({ status: "red", warnings: ["alles", "sadaqa-drittel"], recommendations: [] });
  });

  it("gesperrt ohne Schalter, ohne Fachgebiet oder ohne Texteintrag; die Route antwortet 403", async () => {
    expect(ampelFreigegeben()).toBe(false);
    expect(ampelFreigegeben({ flag: true, areas: FREIGEGEBEN })).toBe(false);
    expect(ampelFreigegeben({ flag: false, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN })).toBe(false);
    expect(ampelFreigegeben(frei)).toBe(true);
    const res = await AMPEL_POST(anfrage());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ gesperrt: true });
  });

  it("Reihenfolge: Sperre (403) vor Login (401) vor Rate-Limit (429) vor Eingabe (400)", async () => {
    const aufrufe: string[] = [];
    const b = (nutzer: string | null, erlaubt = true): AnfrageBausteine => ({
      nutzer: async () => (aufrufe.push("nutzer"), nutzer),
      rateLimit: (k) => (aufrufe.push(k), { allowed: erlaubt }),
    });
    expect((await ampelAnfrage(anfrage(), { flag: true, areas: FREIGEGEBEN }, b("u1"))).status).toBe(403);
    expect(aufrufe).toEqual([]);
    expect((await ampelAnfrage(anfrage(), frei, b(null))).status).toBe(401);
    expect((await ampelAnfrage(anfrage(), frei, b("u1", false))).status).toBe(429);
    expect(aufrufe).toEqual(["nutzer", "nutzer", "ampel:u1"]);
    expect((await ampelAnfrage(anfrage({ ...EINGABE, extra: 1 }), frei, b("u1"))).status).toBe(400);
    const ok = await ampelAnfrage(anfrage(), frei, b("u1"));
    expect(ok).toMatchObject({ status: 200, body: { status: "red", label: "Möglicher Konflikt mit festen Erbanteilen" } });
    if (ok.status === 200) expect(ok.body.warnungen.join(" ")).toContain("Drittel");
  });

  it("strenge Eingabeprüfung", () => {
    expect(parseAmpelEingabe(EINGABE)).not.toBeNull();
    expect(parseAmpelEingabe({ ...EINGABE, stepchildren: "ja" })).toBeNull();
    expect(parseAmpelEingabe({ ...EINGABE, desiredWasiyyah: "x".repeat(2001) })).toBeNull();
    expect(parseAmpelEingabe([])).toBeNull();
  });

  it("verständliche Meldungen bei 401, 403, 429 und Fehlern", () => {
    expect(abrufMeldung(401)).toContain("melde dich an");
    expect(abrufMeldung(403)).toContain("gesperrt");
    expect(abrufMeldung(429)).toContain("warte eine Minute");
    expect(abrufMeldung(500)).toContain("später erneut");
  });

  it("die Modellrechnung zeigt bei 429 die Meldung und lässt einen neuen Versuch zu", async () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ fehler: "x" }), { status: 429 })));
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
    const opts = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
    render(<I18nProvider><TestamentVorbereitung regelwerk={faraidRegelwerkStatus(opts)} hinweise={vorbereitungHinweise({ regelwerkFreigegeben: true })} /></I18nProvider>);
    fireEvent.click(screen.getByTestId("faraid-request"));
    await waitFor(() => expect(screen.getByTestId("faraid-message").textContent).toContain("warte eine Minute"));
    expect(screen.getByTestId("faraid-request")).toBeTruthy();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe("Prüfskript je Text (AB-7)", () => {
  const SKRIPT = path.join(ROOT, "scripts", "validate-erbrecht-release.mjs");
  const register = JSON.parse(readFileSync(path.join(SRC, "lib", "release", "erbrecht-inhalte.json"), "utf8"));
  const lauf = (inhalte: unknown[], fachgebiete: Record<string, boolean>) => {
    const dir = mkdtempSync(path.join(tmpdir(), "erbrecht-"));
    writeFileSync(path.join(dir, "r.json"), JSON.stringify({ ...register, inhalte }));
    writeFileSync(path.join(dir, "l.json"), JSON.stringify({ fachgebiete, inhalte: [] }));
    return spawnSync("node", [SKRIPT, path.join(dir, "r.json"), path.join(dir, "l.json")], { encoding: "utf8" });
  };
  const form = register.inhalte.find((x: { id: string }) => x.id === "norm.form");

  it("das ausgelieferte Register ist ohne Befund (kein Eintrag aktiv)", () => {
    const r = spawnSync("node", [SKRIPT], { cwd: ROOT, encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("0 aktiv freigegeben");
  });

  it("positiv: aktiver Eintrag mit passendem Hash und freigegebenem Fachgebiet", () => {
    const r = lauf([{ ...form, freigabe: eintrag("norm.form") }], { religion: false, medizin: false, recht: true });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("1 aktiv freigegeben");
  });

  it.each([
    ["falscher Hash", { ...eintrag("norm.form"), hash: "0".repeat(32) }, { recht: true }],
    ["geänderte Fachgebiete", eintrag("norm.form", undefined, ["religion", "recht"]), { recht: true, religion: true }],
    ["Fachgebiet nicht freigegeben", eintrag("norm.form"), { recht: false }],
    ["ohne Bericht", { ...eintrag("norm.form"), bericht: null }, { recht: true }],
    ["Prüfung ausstehend", { ...eintrag("norm.form"), pruefung: "ausstehend" }, { recht: true }],
  ])("negativ: %s → Befund, Exit 1", (_name, freigabe, fachgebiete) => {
    const r = lauf([{ ...form, freigabe }], fachgebiete as Record<string, boolean>);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("norm.form");
  });

  it("Struktur: falsches Fachgebiet oder fehlender Eintrag", () => {
    expect(lauf([{ ...form, fachgebiete: ["steuer"] }], {}).status).toBe(1);
    expect(lauf([{ ...form, fachgebiete: [] }], {}).status).toBe(1);
    expect(lauf([{ ...form, freigabe: undefined }], {}).status).toBe(1);
  });

  it("ist in validate-release.mjs und deploy-preflight.sh eingebunden", () => {
    expect(readFileSync(path.join(ROOT, "scripts", "validate-release.mjs"), "utf8")).toContain("scripts/validate-erbrecht-release.mjs");
    expect(readFileSync(path.join(ROOT, "scripts", "deploy-preflight.sh"), "utf8")).toContain("node scripts/validate-erbrecht-release.mjs");
  });
});

describe("Bundle-Prüfskript (RC-M1, RC-L7)", () => {
  const SKRIPT = path.join(ROOT, "scripts", "check-erbrecht-bundle.mjs");
  const lauf = (dateien: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), "bundle-"));
    for (const [name, inhalt] of Object.entries(dateien)) {
      const p = path.join(dir, name);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, inhalt);
    }
    if (!existsSync(path.join(dir, "static"))) mkdirSync(path.join(dir, "static"));
    if (!existsSync(path.join(dir, "server", "app"))) mkdirSync(path.join(dir, "server", "app"), { recursive: true });
    return spawnSync("node", [SKRIPT, dir], { cwd: ROOT, encoding: "utf8" });
  };

  it("findet nichts in einem sauberen Build", () => {
    expect(lauf({ "static/a.js": 'var a="Hinweis zur rechtlichen Einordnung folgt nach Prüfung.";' }).status).toBe(0);
  });

  it.each([
    ["kurzes Normzitat im Bundle", "static/a.js", 'x="(§ 2087 BGB)"'],
    ["Normzitat mit JS-Escapes", "static/b.js", 'x="\\u00a7\\u00a7 2147 ff., 2065 BGB"'],
    ["kurzes Label in vorgerendertem HTML", "server/app/seite.html", "<p>Klärungsbedarf</p>"],
    ["Registertext mit HTML-Entities", "server/app/seite.html", "<p>M&ouml;glicher Konflikt mit festen Erbanteilen</p>"],
    ["Registertext mit numerischer Entity und React-Trenner", "server/app/s2.html", "<p>Ein ungeborenes Kind<!-- --> kann erben&#46;</p>"],
    ["Registertext im RSC", "server/app/seite.rsc", '1:["$","p",null,{"children":"Ein ungeborenes Kind kann erben."}]'],
    ["Regelwerk-Id im Bundle", "static/c.js", 'id:"sunni-nuclear-family"'],
    ["Regelwerk-Kopf mit freigegeben:true", "server/app/v.html", 'regelwerk":{"id":"sunni-nuclear-family","version":"0.1.1","freigegeben":true}'],
  ])("Treffer: %s", (_name, datei, inhalt) => {
    const r = lauf({ [datei]: inhalt });
    expect(r.status, r.stdout).toBe(1);
  });

  it("erlaubt nur den Regelwerk-Kopf mit freigegeben:false; kein Fehlalarm bei ähnlichen Normzitaten; Servercode ist kein Browserartefakt", () => {
    const r = lauf({
      "server/app/v.html": 'regelwerk\\":{\\"id\\":\\"sunni-nuclear-family\\",\\"version\\":\\"0.1.1\\",\\"freigegeben\\":false}',
      "static/d.js": 'x="§ 20870 BGB und §§ 2303 ff. BGBl"',
      "server/app/route.js": 'x="Ehefrau(en) mit Kindern"',
    });
    expect(r.status, r.stdout).toBe(0);
  });

  it("prüft alle Registertexte, auch die kurzen, und die Erbrechner-Ids", async () => {
    const { suchtexte, RECHNER } = await import("../../scripts/check-erbrecht-bundle.mjs");
    const texte = suchtexte() as { id: string; text: string; wort: RegExp | null }[];
    // every single-line register text, the lines of the B templates and checklists, the rule texts (RC-M3), RECHNER
    for (const x of ERBRECHT_INHALTE.filter((y) => !y.text.includes("\n"))) expect(texte.some((t) => t.id === x.id && t.text === x.text), x.id).toBe(true);
    for (const x of ERBRECHT_INHALTE.filter((y) => y.text.includes("\n"))) expect(texte.some((t) => t.id === x.id), x.id).toBe(true);
    expect(texte.some((t) => t.id === "form:rule-texts:KAFAN_RULES.1")).toBe(true);
    expect(texte.filter((t) => t.id === "rechner").length).toBe(RECHNER.length);
    expect(RECHNER).toContain("sunni-nuclear-family");
    expect(texte.filter((x: { wort: RegExp | null }) => x.wort).length).toBeGreaterThan(8);
  });

  it("läuft im Image-Build nach npm run build, und die Preflight verlangt das", () => {
    const docker = readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    expect(docker.indexOf("RUN node scripts/check-erbrecht-bundle.mjs .next")).toBeGreaterThan(docker.indexOf("RUN npm run build"));
    expect(readFileSync(path.join(ROOT, "scripts", "deploy-preflight.sh"), "utf8")).toContain("grep -qE '^RUN node scripts/check-erbrecht-bundle\\.mjs \\.next([[:space:]]|$)' Dockerfile");
  });
});

describe("Größengrenze der gesperrten Schnittstellen (RC-L3)", () => {
  const frei = { ruleSet: REVIEWED, featureEnabled: true, areas: FREIGEGEBEN };
  const b: AnfrageBausteine = { nutzer: async () => "u1", rateLimit: () => ({ allowed: true }) };

  it("Content-Length über 16 KB: 413, ohne den Body zu lesen", async () => {
    const req = new Request("http://localhost/x", { method: "POST", body: JSON.stringify(INPUT), headers: { "content-length": String(17 * 1024) } });
    const json = vi.spyOn(req, "json");
    expect((await modellrechnungAnfrage(req, frei, b)).status).toBe(413);
    expect(json).not.toHaveBeenCalled();
    expect(req.bodyUsed).toBe(false);
  });

  it("ohne Content-Length: gestreamt bis zur Grenze, dann 413", async () => {
    const gross = new ReadableStream({
      start(c) {
        for (let i = 0; i < 40; i++) c.enqueue(new TextEncoder().encode("x".repeat(1024)));
        c.close();
      },
    });
    const req = new Request("http://localhost/x", { method: "POST", body: gross, duplex: "half" } as RequestInit);
    expect((await ampelAnfrage(req, { flag: true, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN }, b)).status).toBe(413);
  });

  it("falsche Content-Length (kleiner als der Body): die Streamgrenze greift trotzdem", async () => {
    const req = new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ x: "y".repeat(20000) }), headers: { "content-length": "10" } });
    expect((await modellrechnungAnfrage(req, frei, b)).status).toBe(413);
  });

  it("die Grenze greift erst nach Sperre, Anmeldung und Rate-Limit; kleine Bodys gehen durch", async () => {
    const gross = () => new Request("http://localhost/x", { method: "POST", body: "x".repeat(20000) });
    expect((await modellrechnungAnfrage(gross(), {}, b)).status).toBe(403);
    expect((await modellrechnungAnfrage(gross(), frei, { ...b, nutzer: async () => null })).status).toBe(401);
    expect((await modellrechnungAnfrage(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(INPUT) }), frei, b)).status).toBe(200);
    expect(abrufMeldung(413)).toContain("zu umfangreich");
  });

  it("der Knopf „Hinweise abrufen“ sagt, dass die Angaben zur Auswertung an den Server gehen und nicht gespeichert werden", async () => {
    const { TestamentErbe } = await import("@/app/dashboard/testament/testament-client");
    render(<I18nProvider><TestamentErbe ampelFreigegeben /></I18nProvider>);
    expect(screen.getByTestId("inheritance-hints-privacy").textContent).toMatch(/an den Server.*nicht gespeichert/);
  });
});

describe("Redaktionsnotizen nicht im Client-Modul (RC-L5)", () => {
  it("field-ids.ts enthält weder empfehlung noch labelBisher; sie liegen server-only für die Redaktionsseite", () => {
    const client = readFileSync(path.join(SRC, "lib", "help", "field-ids.ts"), "utf8");
    expect(client).not.toMatch(/empfehlung|labelBisher/);
    const red = readFileSync(path.join(SRC, "lib", "help", "field-ids-redaktion.ts"), "utf8");
    expect(red.startsWith('import "server-only";')).toBe(true);
    expect(readFileSync(path.join(SRC, "app", "wissen", "redaktion", "hilfetexte", "page.tsx"), "utf8")).toContain("HELP_FIELD_REDAKTION");
  });
});

describe("RC-M3: fachliche B-Inhalte im Register, serverseitig und fail-closed (Owner 02.12.2026)", () => {
  const CLISTE = JSON.parse(readFileSync(path.join(SRC, "lib", "release", "islamische-inhalte.json"), "utf8")) as { fachgebiete: Record<string, boolean>; inhalte: { id: string; art: string; version: string; text?: string; status?: string; fachgebiete: string[]; aktiv: boolean; hash: string | null }[] };

  it("Vollständigkeit: jeder Regeltext, jede Vorlage und jeder Checklisteneintrag steht wortgleich im Register, gesperrt", async () => {
    const b = await import("@/lib/release/b-inhalte");
    const { LETTER_TEMPLATE_SET } = await import("@/lib/vorsorge/digital-letter-templates");
    const { CHECKLIST_ENTRIES } = await import("@/lib/burial/checklist-data");
    expect(b.ALLE_REGELN).toHaveLength(19);
    for (const r of b.ALLE_REGELN) {
      const e = CLISTE.inhalte.find((x) => x.art === "regeltext" && x.id === r.id);
      expect(e, r.id).toBeTruthy();
      expect(e!.text, r.id).toBe(r.text);
      expect(e!.version).toBe(b.REGEL_VERSION);
      expect(e!.fachgebiete, r.id).toContain("religion");
      expect(e!.aktiv).toBe(false);
      expect(e!.hash).toBeNull();
    }
    expect(CLISTE.inhalte.find((x) => x.id === "form:rule-texts:KAFAN_RULES.1")!.fachgebiete).toEqual(["religion", "recht"]);
    expect(LETTER_TEMPLATE_SET.vorlagen).toHaveLength(8);
    expect(CHECKLIST_ENTRIES).toHaveLength(69);
    for (const t of LETTER_TEMPLATE_SET.vorlagen) {
      const e = ERBRECHT_INHALTE.find((x) => x.id === b.vorlageId(t));
      expect(e?.text, t.id).toBe(b.vorlageText(t));
      expect(e!.fachgebiete, t.id).toContain("recht");
      expect(e!.freigabe.aktiv).toBe(false);
    }
    for (const c of CHECKLIST_ENTRIES) {
      const e = ERBRECHT_INHALTE.find((x) => x.id === b.checklisteId(c));
      expect(e?.text, c.id).toBe(b.checklisteText(c));
      expect(e!.fachgebiete, c.id).toContain("recht");
      expect(e!.freigabe.aktiv).toBe(false);
    }
    expect(Object.values(CLISTE.fachgebiete)).toEqual([false, false, false]);
  });

  it("die drei Inhaltsmodule und b-inhalte.ts sind server-only", () => {
    for (const f of ["lib/vorsorge/rule-texts.ts", "lib/vorsorge/digital-letter-templates.ts", "lib/burial/checklist-data.ts", "lib/release/b-inhalte.ts"]) {
      expect(readFileSync(path.join(SRC, f), "utf8").startsWith('import "server-only";'), f).toBe(true);
    }
  });

  it("ausgeliefert: auch mit Vorschau-Schalter geht nichts hinaus; die Routen antworten {preview:false}", async () => {
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
    const b = await import("@/lib/release/b-inhalte");
    expect(b.regelnAntwort({ preview: true })).toEqual({ preview: false });
    expect(b.vorlagenAntwort({ preview: true })).toEqual({ preview: false });
    expect(b.checklisteAntwort({ kind: "germany", bundesland: "BW" }, { preview: true })).toEqual({ preview: false });
    const regeln = await import("@/app/api/vorsorge/regeln/route");
    const vorlagen = await import("@/app/api/digitaler-nachlass/vorlagen/route");
    const liste = await import("@/app/api/bestattung/checkliste/route");
    expect(await (await regeln.GET()).json()).toEqual({ preview: false });
    expect(await (await vorlagen.GET()).json()).toEqual({ preview: false });
    expect(await (await liste.GET(new Request("http://x/api/bestattung/checkliste?kind=germany&bundesland=BW"))).json()).toEqual({ preview: false });
    vi.unstubAllEnvs();
  });

  it("positiv: Vorschau-Schalter UND Freigabe liefern die Inhalte; ohne Schalter nichts, auch freigegeben", async () => {
    const b = await import("@/lib/release/b-inhalte");
    const { bFreigabe } = await import("./helpers/b-freigabe");
    const r = b.regelnAntwort(bFreigabe(true)) as { preview: true; rules: Record<string, unknown[]>; notes: object; prayerPlaceSource?: object };
    expect(Object.values(r.rules).flat()).toHaveLength(13);
    expect(Object.keys(r.notes)).toHaveLength(5);
    expect(r.prayerPlaceSource).toBeTruthy();
    expect((b.vorlagenAntwort(bFreigabe(true)) as { vorlagen: unknown[] }).vorlagen).toHaveLength(8);
    expect((b.checklisteAntwort({ kind: "germany", bundesland: "BW" }, bFreigabe(true)) as { entries: unknown[] }).entries.length).toBeGreaterThan(0);
    expect(b.regelnAntwort(bFreigabe(false))).toEqual({ preview: false });
    expect(b.vorlagenAntwort(bFreigabe(false))).toEqual({ preview: false });
  });

  it("negativ: falsches Fachgebiet, fehlender Eintrag, falscher Hash oder geänderter Text sperren je Text", async () => {
    const b = await import("@/lib/release/b-inhalte");
    const { bFreigabe, ALLE_FACHGEBIETE } = await import("./helpers/b-freigabe");
    const f = bFreigabe(true);
    const kafan = b.ALLE_REGELN.find((x) => x.id === "form:rule-texts:KAFAN_RULES.1")!;
    expect(b.regelFreigegeben(kafan, f)).toBe(true);
    expect(b.regelFreigegeben(kafan, { ...f, areas: { ...ALLE_FACHGEBIETE, recht: false } })).toBe(false);
    expect(b.regelFreigegeben({ ...kafan, text: kafan.text + " geändert" }, f)).toBe(false);
    const ohneHash = f.entries!.map((e) => (e.id === kafan.id ? { ...e, hash: "0".repeat(32) } : e));
    expect(b.regelFreigegeben(kafan, { ...f, entries: ohneHash })).toBe(false);
    const { LETTER_TEMPLATE_SET } = await import("@/lib/vorsorge/digital-letter-templates");
    const t = LETTER_TEMPLATE_SET.vorlagen[0];
    expect(b.vorlageFreigegeben(t, f)).toBe(true);
    expect(b.vorlageFreigegeben(t, { ...f, areas: { religion: true, medizin: true, recht: false } })).toBe(false);
    expect(b.vorlageFreigegeben({ ...t, hinweise: [...t.hinweise, "neu"] }, f)).toBe(false);
    expect(b.vorlageFreigegeben(t, { ...f, eintraege: { ...f.eintraege, [b.vorlageId(t)]: { ...(f.eintraege![b.vorlageId(t)] as object), aktiv: false } } })).toBe(false);
  });

  it("Teilfreigabe: nur freigegebene Regeltexte gehen hinaus; die übrigen Kästen zeigen den neutralen Hinweis", async () => {
    const b = await import("@/lib/release/b-inhalte");
    const { bFreigabe, regelEintraegeFreigegeben } = await import("./helpers/b-freigabe");
    const nurEine = regelEintraegeFreigegeben().map((e) => (e.art === "regeltext" && e.id !== "form:rule-texts:GHUSL_RULES.1" ? { ...e, aktiv: false } : e));
    const r = b.regelnAntwort({ ...bFreigabe(true), entries: nurEine }) as { preview: true; rules: Record<string, { id: string }[]>; notes: object; prayerPlaceSource?: object };
    expect(r.rules.ghusl.map((x) => x.id)).toEqual(["form:rule-texts:GHUSL_RULES.1"]);
    expect(r.rules.kafan).toEqual([]);
    expect(r.notes).toEqual({});
    expect(r.prayerPlaceSource).toBeUndefined();
    const { clearUnreviewedCache } = await import("@/lib/vorsorge/unreviewed");
    clearUnreviewedCache();
    vi.stubGlobal("fetch", async () => Response.json(r));
    const { RuleInfo } = await import("@/components/vorsorge/rule-info");
    render(<><RuleInfo title="Ghusl" set="ghusl" testId="g" /><RuleInfo title="Kafan" set="kafan" testId="k" /></>);
    await waitFor(() => expect(screen.getByTestId("g").textContent).toContain("Ṣaḥīḥ al-Buḫārī 1253"));
    expect(screen.getByTestId("k-restricted")).toBeTruthy();
    vi.unstubAllGlobals();
    clearUnreviewedCache();
  });

  it("Wächter: die B-Inhalte stehen nur in ihren Server-Modulen und den Registern, nicht im übrigen Code", async () => {
    const { NEUTRALE_ZEILEN } = await import("../../scripts/check-erbrecht-bundle.mjs");
    // Server-only content stores are left out: the B sources, the two registers and the knowledge articles of Strang C
    // (server-only, released per article with hash; they quote some of the same statements and law links).
    const quellen = dateien(SRC).filter((f) => !/lib\/vorsorge\/rule-texts\.ts$|lib\/digital-letters\/schreibvorlagen-digital\.json$|lib\/burial\/checklisten-bestattung\.json$|lib\/release\/(erbrecht-inhalte|islamische-inhalte)\.json$|modules\/islamic-knowledge\/full-articles\//.test(f));
    const proben = CLISTE.inhalte.filter((x) => x.art === "regeltext").map((x) => x.text!).filter((t) => t.length >= 30);
    for (const x of ERBRECHT_INHALTE.filter((y) => y.kanal === "bestattung-checklisten" || y.kanal === "digitaler-nachlass-vorlagen")) {
      proben.push(...x.text.split("\n").filter((z) => z.length >= 40 && !z.startsWith("http") && !NEUTRALE_ZEILEN.has(z)));
    }
    const funde: string[] = [];
    for (const f of quellen) {
      const code = readFileSync(f, "utf8");
      for (const p of proben) if (code.includes(p)) funde.push(`${path.relative(ROOT, f)}: ${p.slice(0, 50)}`);
    }
    expect(funde).toEqual([]);
  });
});
