import { describe, expect, it } from "vitest";
import {
  AUSSCHLUSSKRITERIEN,
  berechneDeutsch,
  darfAngezeigtWerden,
  ERBVERGLEICH_PRUEFUNG,
  ERBVERGLEICH_VERSION,
  isErbvergleichDisplayable,
  isErbvergleichEnabled,
  nutzeransicht,
  pruefeEingabe,
  SONDERUMSTAENDE,
  vergleiche,
  type AkId,
  type Erbvergleich,
  type ErbvergleichErgebnis,
  type ErbvergleichInput,
} from "@/lib/erbvergleich";
import { add, ONE, ZERO, compare, toString as t, type Fraction } from "@/lib/inheritance/fraction";
import { calculateFaraid } from "@/lib/inheritance/calculate";
import { SUNNI_NUCLEAR_FAMILY_V1 } from "@/lib/inheritance/rulesets";
import type { FaraidCaseInput } from "@/lib/inheritance/types";

const kind = (id: string, sex: "m" | "f", alive = true, children: ErbvergleichInput["kinder"] = []) => ({ id, sex, alive, children });
const alleAk = (ja: AkId[] = []) => Object.fromEntries(Object.keys(AUSSCHLUSSKRITERIEN).map((id) => [id, ja.includes(id as AkId)])) as Record<AkId, boolean>;
const keineSonderumstaende = () => Object.fromEntries(SONDERUMSTAENDE.map((k) => [k, false])) as ErbvergleichInput["sonderumstaende"];
/** A complete input: every decision-relevant fact answered (all "no" unless overridden). */
const base = (over: Partial<ErbvergleichInput> = {}): ErbvergleichInput => ({
  erblasser: { sex: "m" },
  ehegatten: [],
  kinder: [],
  vater: { id: "vater", alive: false },
  mutter: { id: "mutter", alive: false },
  geschwister: [],
  grosselternLeben: false,
  ausschlusskriterien: alleAk(),
  sonderumstaende: keineSonderumstaende(),
  ...over,
});
const ehefrau = { id: "e", sex: "f" as const };
const summe = (r: Record<string, Fraction>) => Object.values(r).reduce(add, ZERO);
const text = (r: Record<string, Fraction>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, t(v)]));
const ergebnis = (r: ErbvergleichErgebnis): Erbvergleich => {
  if (r.status !== "ergebnis") throw new Error(JSON.stringify(r));
  return r;
};

describe("berechneDeutsch", () => {
  it("verteilt rekursiv nach Stämmen (Urenkel)", () => {
    const r = berechneDeutsch(base({ kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m", false, [kind("b11", "f"), kind("b12", "m")]), kind("b2", "f")])] }));
    expect(text(r.anteile)).toEqual({ a: "1/2", b11: "1/8", b12: "1/8", b2: "1/4" });
  });

  it("ein vorverstorbenes Kind ohne Abkömmlinge zählt nicht als Stamm", () => {
    const r = berechneDeutsch(base({ kinder: [kind("a", "m"), kind("b", "f", false)] }));
    expect(t(r.anteile.a)).toBe("1");
  });

  it("Summe der Anteile ist immer genau 1, wenn berechnet", () => {
    const faelle: ErbvergleichInput[] = [
      base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", kinder: [kind("a", "m"), kind("b", "f"), kind("c", "f")] }),
      base({ ehegatten: [ehefrau], gueterstand: "guetertrennung", kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m"), kind("b2", "m")])] }),
      base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", mutter: { id: "mutter", alive: true }, geschwister: [{ ...kind("x", "m"), seite: "muetterlich" }, { ...kind("y", "f"), seite: "vaeterlich" }] }),
    ];
    for (const f of faelle) {
      const r = berechneDeutsch(f);
      expect(r.status).toBe("berechnet");
      expect(compare(summe(r.anteile), ONE)).toBe(0);
    }
  });

  // § 1931 Abs. 4 verweist selbst auf § 1924 Abs. 3 (Fable N7); Kanzlei bestätigt die Lesart.
  it("Gütertrennung: vorverstorbenes Kind mit Abkömmlingen zählt als Kind (§ 1931 Abs. 4 i. V. m. § 1924 Abs. 3)", () => {
    const r = berechneDeutsch(base({ ehegatten: [ehefrau], gueterstand: "guetertrennung", kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m")])] }));
    expect(t(r.anteile.e)).toBe("1/3");
    expect(t(r.anteile.b1)).toBe("1/3");
  });

  it("kleiner Pflichtteil: ohne Erhöhung erhalten Kinder 3/(8n)", () => {
    const r = berechneDeutsch(base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", kinder: [kind("a", "m"), kind("b", "f"), kind("c", "f")] }), { ohneZugewinnErhoehung: true });
    expect(t(r.pflichtteile.e)).toBe("1/8");
    expect(t(r.pflichtteile.a)).toBe("1/8"); // 3/(8·3)
  });

  it("Geschwister und Großeltern sind nie pflichtteilsberechtigt", () => {
    const r = berechneDeutsch(base({ geschwister: [{ ...kind("x", "m"), seite: "voll" }] }));
    expect(t(r.anteile.x)).toBe("1");
    expect(r.pflichtteile).toEqual({});
  });

  it("Erbrecht des Staates / vierte Ordnung wird nicht berechnet", () => {
    const leer = (a: string, b: string) => ({ grossvater: { id: a, alive: false }, grossmutter: { id: b, alive: false }, gemeinsameAbkoemmlinge: [] });
    const r = berechneDeutsch(base({ grosseltern: { vaeterlich: leer("g1", "g2"), muetterlich: leer("g3", "g4") } }));
    expect(r.status).toBe("nicht_berechenbar");
    expect(r.ordnung).toBe(4);
  });

  it("jedes Ausschlusskriterium ist mit R1-Regeln hinterlegt", () => {
    expect(Object.keys(AUSSCHLUSSKRITERIEN)).toHaveLength(28);
    for (const ak of Object.values(AUSSCHLUSSKRITERIEN)) expect(ak.ruleIds.every((id) => /^R1-\d{3}$/.test(id))).toBe(true);
  });

  it("M5: Wahl-Zugewinngemeinschaft und Hof (AK-12) werden nicht berechnet", () => {
    expect(berechneDeutsch(base({ ehegatten: [ehefrau], gueterstand: "wahl_zugewinngemeinschaft", kinder: [kind("a", "m")] })).status).toBe("nicht_berechenbar");
    expect(berechneDeutsch(base({ kinder: [kind("a", "m")], ausschlusskriterien: alleAk(["AK-12"]) })).status).toBe("nicht_berechenbar");
  });

  it("N5: Tötung im Raum (Erbunwürdigkeit) wird deutsch nicht berechnet", () => {
    const r = berechneDeutsch(base({ kinder: [kind("a", "m")], sonderumstaende: { ...keineSonderumstaende(), toetung: true } }));
    expect(r.status).toBe("nicht_berechenbar");
  });
});

describe("Eingabeprüfung (H1, H2, N5)", () => {
  it("H2: nur „ein Sohn“ eingegeben → fehlend mit Liste, nicht berechnet", () => {
    const r = vergleiche({ erblasser: { sex: "m" }, ehegatten: [], kinder: [kind("s", "m")] } as unknown as ErbvergleichInput);
    expect(r.status).toBe("fehlend");
    if (r.status === "fehlend") {
      expect(r.fehlend).toEqual(expect.arrayContaining(["Lebt der Vater?", "Lebt die Mutter?", "Geschwister (keine oder Angaben)", "Leben Großeltern?", "Ausschlusskriterien AK-01 bis AK-28", "Besondere Umstände"]));
    }
  });

  it("H2: jedes der 28 Ausschlusskriterien und jeder Sonderumstand muss beantwortet sein", () => {
    const ak = alleAk() as Partial<Record<AkId, boolean>>;
    delete ak["AK-13"];
    const su = keineSonderumstaende() as Partial<ErbvergleichInput["sonderumstaende"]>;
    delete su.verschollen;
    const r = pruefeEingabe(base({ kinder: [kind("s", "m")], ausschlusskriterien: ak as Record<AkId, boolean>, sonderumstaende: su as ErbvergleichInput["sonderumstaende"] }));
    expect(r.fehlend).toEqual(["AK-13: Minderjährige Erben", "Besonderer Umstand: verschollen"]);
  });

  it("H2: Ehegatte ohne Güterstand, vorverstorbenes Kind ohne Angabe zu Abkömmlingen → fehlend", () => {
    const r = pruefeEingabe(base({ ehegatten: [ehefrau], kinder: [{ id: "k", sex: "m", alive: false }] }));
    expect(r.fehlend).toEqual(["Güterstand", "Abkömmlinge von k (keine oder Angaben)"]);
  });

  it("H1 (Fable-Szenario): Großvater in der Struktur lebt, Angabe „Leben Großeltern?“ fehlt bzw. widerspricht → nicht berechnet", () => {
    const grosseltern = {
      vaeterlich: { grossvater: { id: "gv", alive: true }, grossmutter: { id: "gm", alive: false }, gemeinsameAbkoemmlinge: [] },
      muetterlich: { grossvater: { id: "gv2", alive: false }, grossmutter: { id: "gm2", alive: false }, gemeinsameAbkoemmlinge: [] },
    };
    const fall = { kinder: [kind("s", "m")], mutter: { id: "mutter", alive: true }, grosseltern };
    const ohneAngabe = { ...base(fall) } as Partial<ErbvergleichInput>;
    delete ohneAngabe.grosselternLeben;
    expect(vergleiche(ohneAngabe as ErbvergleichInput).status).toBe("fehlend");
    const widerspruch = vergleiche(base({ ...fall, grosselternLeben: false }));
    expect(widerspruch.status).toBe("fehlend");
    if (widerspruch.status === "fehlend") expect(widerspruch.fehlend[0]).toContain("Widerspruch");
    // Consistent answer: the grandfather (R2-037) is outside the agreed scope → no farāʾiḍ numbers.
    const richtig = ergebnis(vergleiche(base({ ...fall, grosselternLeben: true })));
    expect(richtig.islamisch.status).toBe("fachpruefung_noetig");
    expect(richtig.islamisch.anteile).toEqual({});
  });

  it("N5: doppelte IDs und unbekannte AK-ID → eingabefehler statt Exception", () => {
    const doppelt = vergleiche(base({ ehegatten: [{ id: "x", sex: "f" }], gueterstand: "zugewinngemeinschaft", kinder: [kind("x", "m")] }));
    expect(doppelt).toEqual({ status: "eingabefehler", fehler: ["Doppelte Personen-ID: x"] });
    const unbekannt = vergleiche(base({ kinder: [kind("s", "m")], ausschlusskriterien: { ...alleAk(), "AK-99": true } as Record<AkId, boolean> }));
    expect(unbekannt.status).toBe("eingabefehler");
  });
});

describe("Farāʾiḍ-Seite: Sperren (M2, M3, N8)", () => {
  it("M2: Erblasserin mit zwei Ehegatten → gesperrt", () => {
    const r = ergebnis(vergleiche(base({ erblasser: { sex: "f" }, ehegatten: [{ id: "e1", sex: "m" }, { id: "e2", sex: "m" }], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m")] })));
    expect(r.islamisch.status).toBe("gesperrt");
    expect(r.islamisch.anteile).toEqual({});
  });

  it("N8: Ehegatte gleichen Geschlechts → gesperrt", () => {
    const r = ergebnis(vergleiche(base({ ehegatten: [{ id: "e", sex: "m" }], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m")] })));
    expect(r.islamisch.status).toBe("gesperrt");
  });

  it("M3: beide Eltern und Großeltern leben → Fachprüfung (R2-038 offen), keine Anteile", () => {
    const r = ergebnis(vergleiche(base({ kinder: [kind("s", "m")], vater: { id: "vater", alive: true }, mutter: { id: "mutter", alive: true }, grosselternLeben: true })));
    expect(r.islamisch.status).toBe("fachpruefung_noetig");
    expect(r.islamisch.fachpruefung.flatMap((f) => f.ruleIds)).toContain("R2-038");
    expect(text(r.islamisch.internePruefwerte)).toEqual({ vater: "1/6", mutter: "1/6", s: "2/3" });
  });

  it("N5: vorverstorbene andersgläubige Person löst keinen Religionskonflikt aus; lebender andersgläubiger Enkel schon", () => {
    const tot = ergebnis(vergleiche(base({ kinder: [kind("s", "m")], vater: { id: "vater", alive: false, otherReligion: true } })));
    expect(tot.konflikte.map((k) => k.code)).not.toContain("ERBHINDERNIS_RELIGION");
    const enkel = ergebnis(vergleiche(base({ kinder: [kind("s", "m"), { id: "t", sex: "f", alive: false, children: [{ id: "en", sex: "m", alive: true, otherReligion: true }] }] })));
    expect(enkel.konflikte.map((k) => k.code)).toContain("ERBHINDERNIS_RELIGION");
  });
});

describe("M8: Ausschlagungsvariante (Fable-Szenario)", () => {
  it("Ehefrau (ZGG), 2 Söhne, 2 Töchter, Vater, Mutter: Töchter über dem Pflichtteil nur ohne Ausschlagung", () => {
    const r = ergebnis(
      vergleiche(
        base({
          ehegatten: [ehefrau],
          gueterstand: "zugewinngemeinschaft",
          kinder: [kind("s1", "m"), kind("s2", "m"), kind("t1", "f"), kind("t2", "f")],
          vater: { id: "vater", alive: true },
          mutter: { id: "mutter", alive: true },
        })
      )
    );
    const t1 = r.zeilen.find((z) => z.personId === "t1")!;
    expect(t(t1.islamisch!)).toBe("13/144");
    expect(t1.beiTestamentNachIslam.art).toBe("ueber_pflichtteil");
    expect(t1.beiAusschlagungDesEhegatten).toEqual({ art: "zusatzpflichtteil", quote: expect.anything() });
    const f = t1.beiAusschlagungDesEhegatten!;
    if (f.art === "zusatzpflichtteil") expect(t(f.quote)).toBe("1/288"); // 3/32 − 13/144 = 27/288 − 26/288
    expect(r.konflikte.find((k) => k.code === "UNTER_PFLICHTTEIL_BEI_AUSSCHLAGUNG")?.personIds).toEqual(["t1", "t2"]);
  });
});

describe("Schalter und Anzeige (M4)", () => {
  const p = { name: "X", datum: "2026-12-01", version: ERBVERGLEICH_VERSION };
  const geprueftesRegelwerk = { ...SUNNI_NUCLEAR_FAMILY_V1, reviewStatus: "scholar_reviewed" as const, reviewedBy: "Y", reviewedAt: "2026-12-01" };
  const fall = ergebnis(vergleiche(base({ kinder: [kind("s", "m"), kind("t", "f")] })));

  it("ist ohne Umgebungsvariable aus und ohne eingetragene Prüfungen nie anzeigbar", () => {
    expect(isErbvergleichEnabled({})).toBe(false);
    expect(isErbvergleichEnabled({ AMANAH_ERBVERGLEICH: "true" })).toBe(true);
    expect(isErbvergleichDisplayable(true)).toBe(false);
    expect(ERBVERGLEICH_PRUEFUNG).toEqual({});
    expect(Object.isFrozen(ERBVERGLEICH_PRUEFUNG)).toBe(true);
    expect(darfAngezeigtWerden(fall, true)).toBe(false);
  });

  it("verlangt passende Version beider Prüfvermerke und ein geprüftes Regelwerk", () => {
    expect(isErbvergleichDisplayable(true, { kanzlei: p }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: { ...p, version: "0.0.1" } }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: p })).toBe(false); // Regelwerk ungeprüft
    expect(isErbvergleichDisplayable(false, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(true);
  });

  it("sperrt je Fall: nur deutsch und islamisch „berechnet“; Nutzeransicht ohne Pflichtteilszahlen", () => {
    expect(darfAngezeigtWerden(fall, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(true);
    const sonderfall = ergebnis(vergleiche(base({ kinder: [kind("s", "m")], ausschlusskriterien: alleAk(["AK-13"]) })));
    expect(darfAngezeigtWerden(sonderfall, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    const fehlend = vergleiche({} as ErbvergleichInput);
    expect(darfAngezeigtWerden(fehlend, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    const ansicht = nutzeransicht(fall);
    expect(Object.keys(ansicht.zeilen[0]).sort()).toEqual(["gesetzlich", "islamisch", "personId", "rolle"]);
    expect(JSON.stringify(ansicht)).not.toMatch(/pflichtteil"|beiTestament|zusatzpflichtteil/);
  });
});

describe("Korrekturen R2 §4 (A1, A2, A5) und M1", () => {
  const fb: FaraidCaseInput = { deceasedGender: "male", wives: 0, husband: false, sons: 0, daughters: 0, father: false, mother: false, siblings: 0, grandparents: false, sonsChildren: false, differentReligionHeirs: false, nonBiologicalChildren: false, otherSpecialCircumstances: false };

  it("A2/M1: ʿUmariyyatān bleibt gesperrt; der Nutzertext ist neutral (keine Quote, keine Regel-ID)", () => {
    const r = calculateFaraid({ ...fb, wives: 1, father: true, mother: true });
    expect(r.status).toBe("blocked");
    if (r.status === "blocked") {
      const s = r.reasons.join(" ");
      expect(s).toContain("wird nicht berechnet");
      expect(s).not.toMatch(/R2-|1\/3|Schulen|Lehrmeinung/);
    }
  });

  it("A5: ʿAwl-Schritt verweist auf R2-063", () => {
    const r = calculateFaraid({ ...fb, deceasedGender: "female", husband: true, daughters: 2, father: true, mother: true });
    if (r.status !== "calculated") throw new Error("blocked");
    const awl = r.steps.find((s) => s.heir === "all")!;
    expect(awl.ruleIds).toEqual(["R2-063"]);
  });

  it("A1: Mutterregel nennt die Geschwister korrekt; jeder Schritt trägt eine R2-ID", () => {
    const r = calculateFaraid({ ...fb, father: true, mother: true });
    if (r.status !== "calculated") throw new Error("blocked");
    expect(r.steps.find((s) => s.heir === "mother")!.rule).toBe("Mutter ohne Kinder und ohne zwei oder mehr Geschwister: 1/3");
    for (const s of r.steps) expect(s.ruleIds?.length).toBeGreaterThan(0);
    const r2 = calculateFaraid({ ...fb, sons: 1, mother: true, siblings: 2 });
    if (r2.status !== "calculated") throw new Error("blocked");
    expect(t(r2.shares.find((s) => s.heir === "mother")!.groupShare)).toBe("1/6");
  });

  it("N10: kein Schritt „Rest an den Vater“, wenn kein Rest bleibt", () => {
    const r = calculateFaraid({ ...fb, daughters: 2, father: true, mother: true });
    if (r.status !== "calculated") throw new Error("blocked");
    expect(r.steps.map((s) => s.rule)).not.toContain("Rest an den Vater als Resterbe");
  });
});
