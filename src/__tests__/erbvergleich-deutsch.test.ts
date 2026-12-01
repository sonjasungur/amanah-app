import { describe, expect, it, vi } from "vitest";
import { pruefkontextAn, pruefkontextAus } from "./helpers/erbvergleich-pruefkontext";
import * as oeffentlich from "@/lib/erbvergleich";
import { erbvergleichFuerNutzer } from "@/lib/erbvergleich";
import {
  AUSSCHLUSSKRITERIEN,
  darfAngezeigtWerden,
  freigabeFuer,
  ERBVERGLEICH_PRUEFUNG,
  ERBVERGLEICH_VERSION,
  erbvergleichIntern,
  isErbvergleichDisplayable,
  isErbvergleichEnabled,
  pruefeEingabe,
} from "@/lib/erbvergleich/intern";
import { berechneDeutsch } from "@/lib/erbvergleich/intern/deutsch";
import { berechneFaraidSeite } from "@/lib/erbvergleich/intern/faraid-seite";
import { nutzeransicht, nutzerfelder } from "@/lib/erbvergleich/intern/schalter";
import { vergleiche as vergleicheDirekt } from "@/lib/erbvergleich/intern/vergleich";
import { SONDERUMSTAENDE, type AkId, type Erbvergleich, type ErbvergleichErgebnis, type ErbvergleichInput } from "@/lib/erbvergleich/types";
import faelle from "./fixtures/erbvergleich-musterfaelle.json";
import { add, ONE, ZERO, compare, toString as t, type Fraction } from "@/lib/inheritance/fraction";
import { calculateFaraid } from "@/lib/inheritance/calculate";
import { SUNNI_NUCLEAR_FAMILY_V1 } from "@/lib/inheritance/rulesets";
import type { FaraidCaseInput } from "@/lib/inheritance/types";

/** Internal entry in the review context (Owner-Vorgabe: tests run through erbvergleichIntern). */
const vergleiche = (input: ErbvergleichInput) => erbvergleichIntern(input, { zweck: "pruefung" });

const kind = (id: string, sex: "m" | "f", alive = true, children: ErbvergleichInput["kinder"] = []) => ({ id, sex, alive, children, ...(alive ? { otherReligion: false } : {}) });
const lebt = (id: string) => ({ id, alive: true, otherReligion: false });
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
const ehefrau = { id: "e", sex: "f" as const, otherReligion: false };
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
      base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", mutter: lebt("mutter"), geschwister: [{ ...kind("x", "m"), seite: "muetterlich" }, { ...kind("y", "f"), seite: "vaeterlich" }] }),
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
      vaeterlich: { grossvater: lebt("gv"), grossmutter: { id: "gm", alive: false }, gemeinsameAbkoemmlinge: [] },
      muetterlich: { grossvater: { id: "gv2", alive: false }, grossmutter: { id: "gm2", alive: false }, gemeinsameAbkoemmlinge: [] },
    };
    const fall = { kinder: [kind("s", "m")], mutter: lebt("mutter"), grosseltern };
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
    const doppelt = vergleiche(base({ ehegatten: [{ id: "x", sex: "f", otherReligion: false }], gueterstand: "zugewinngemeinschaft", kinder: [kind("x", "m")] }));
    expect(doppelt).toEqual({ status: "eingabefehler", fehler: ["Doppelte Personen-ID: x"] });
    const unbekannt = vergleiche(base({ kinder: [kind("s", "m")], ausschlusskriterien: { ...alleAk(), "AK-99": true } as Record<AkId, boolean> }));
    expect(unbekannt.status).toBe("eingabefehler");
  });
});

describe("Farāʾiḍ-Seite: Sperren (M2, M3, N8)", () => {
  it("M2: Erblasserin mit zwei Ehegatten → gesperrt", () => {
    const r = ergebnis(vergleiche(base({ erblasser: { sex: "f" }, ehegatten: [{ id: "e1", sex: "m", otherReligion: false }, { id: "e2", sex: "m", otherReligion: false }], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m")] })));
    expect(r.islamisch.status).toBe("gesperrt");
    expect(r.islamisch.anteile).toEqual({});
  });

  it("N8: Ehegatte gleichen Geschlechts → gesperrt", () => {
    const r = ergebnis(vergleiche(base({ ehegatten: [{ id: "e", sex: "m", otherReligion: false }], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m")] })));
    expect(r.islamisch.status).toBe("gesperrt");
  });

  it("M3: beide Eltern und Großeltern leben → Fachprüfung (R2-038 offen), keine Anteile", () => {
    const r = ergebnis(vergleiche(base({ kinder: [kind("s", "m")], vater: lebt("vater"), mutter: lebt("mutter"), grosselternLeben: true })));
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

describe("M8/NP-1/NP-2: Ausschlagungsvariante mit und ohne Anwachsung", () => {
  const folge = (r: Erbvergleich, id: string) => r.zeilen.find((z) => z.personId === id)!.pruefszenarioAusschlagung!;
  const quote = (f: { art: string; quote?: Fraction }) => (f.quote ? t(f.quote) : f.art);

  it("Fable-Szenario Ehefrau (ZGG), 2 Söhne, 2 Töchter, Eltern: Töchter nur ohne Anwachsung unter dem Pflichtteil", () => {
    const r = ergebnis(vergleiche(base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", kinder: [kind("s1", "m"), kind("s2", "m"), kind("t1", "f"), kind("t2", "f")], vater: lebt("vater"), mutter: lebt("mutter") })));
    expect(t(r.zeilen.find((z) => z.personId === "t1")!.islamisch!)).toBe("13/144");
    expect(quote(folge(r, "t1").ohneAnwachsung as never)).toBe("1/288"); // 3/32 − 13/144
    expect(folge(r, "t1").mitAnwachsung.art).toBe("ueber_pflichtteil"); // 13/144 ÷ 7/8 = 13/126 > 3/32
    const k = r.konflikte.find((x) => x.code === "UNTER_PFLICHTTEIL_BEI_AUSSCHLAGUNG")!;
    expect(k.personIds).toEqual(["t1", "t2"]);
    expect(k.text).toContain("§§ 2094, 2096");
    expect(k.text).toContain("Mit Anwachsung lägen sie darüber");
  });

  it("Ehefrau (ZGG), 2 Söhne, 1 Tochter, Eltern: Tochter auch mit Anwachsung darunter (1/840), ohne 1/60", () => {
    const r = ergebnis(vergleiche(base({ ehegatten: [ehefrau], gueterstand: "zugewinngemeinschaft", kinder: [kind("s1", "m"), kind("s2", "m"), kind("t", "f")], vater: lebt("vater"), mutter: lebt("mutter") })));
    expect(quote(folge(r, "t").ohneAnwachsung as never)).toBe("1/60");
    expect(quote(folge(r, "t").mitAnwachsung as never)).toBe("1/840");
    expect(r.konflikte.find((x) => x.code === "UNTER_PFLICHTTEIL_BEI_AUSSCHLAGUNG")!.text).toContain("Auch mit Anwachsung darunter: t.");
  });

  it("NP-2: Erblasserin, Ehemann (ZGG, genau auf dem großen Pflichtteil), Sohn, Tochter, Eltern – Variante wird trotzdem gerechnet", () => {
    const r = ergebnis(
      vergleiche(base({ erblasser: { sex: "f" }, ehegatten: [{ id: "e", sex: "m", otherReligion: false }], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m"), kind("t", "f")], vater: lebt("vater"), mutter: lebt("mutter") }))
    );
    expect(r.zeilen.find((z) => z.personId === "e")!.beiTestamentNachIslam.art).toBe("ueber_pflichtteil");
    expect(t(r.zeilen.find((z) => z.personId === "t")!.islamisch!)).toBe("5/36");
    expect(quote(folge(r, "t").ohneAnwachsung as never)).toBe("7/144"); // 3/16 − 5/36
    expect(quote(folge(r, "t").mitAnwachsung as never)).toBe("1/432"); // 3/16 − 5/27
    expect(folge(r, "e").ohneAnwachsung.art).toBe("gueterrechtliche_loesung");
  });
});

describe("NP-3: technische Sperre", () => {
  it("die Teilrechner sind nicht öffentlich exportiert und prüfen ihre Eingabe selbst", () => {
    // Exactly one public entry (Owner-Vorgabe 01.12.2026).
    expect(Object.keys(oeffentlich).sort()).toEqual(["erbvergleichFuerNutzer"]);
    const unvollstaendig = { erblasser: { sex: "m" }, ehegatten: [], kinder: [kind("s", "m")] } as unknown as ErbvergleichInput;
    expect(berechneDeutsch(unvollstaendig)).toMatchObject({ status: "nicht_berechenbar", anteile: {} });
    expect(berechneFaraidSeite(unvollstaendig)).toMatchObject({ status: "gesperrt", anteile: {} });
    // H1 scenario directly: grandfather alive in the structure, answer "no" → no numbers.
    const grosseltern = {
      vaeterlich: { grossvater: lebt("gv"), grossmutter: { id: "gm", alive: false }, gemeinsameAbkoemmlinge: [] },
      muetterlich: { grossvater: { id: "gv2", alive: false }, grossmutter: { id: "gm2", alive: false }, gemeinsameAbkoemmlinge: [] },
    };
    expect(berechneFaraidSeite(base({ kinder: [kind("s", "m")], mutter: lebt("mutter"), grosseltern })).anteile).toEqual({});
  });

  it("nutzeransicht() liefert im gesperrten Zustand für keinen der 40 Musterfälle Zahlen", () => {
    for (const fall of faelle.faelle) {
      const r = vergleiche(fall.input as unknown as ErbvergleichInput);
      expect(nutzeransicht(r), fall.id).toBeNull();
    }
    vi.stubEnv("AMANAH_ERBVERGLEICH", "true");
    try {
      for (const fall of faelle.faelle) expect(nutzeransicht(vergleiche(fall.input as unknown as ErbvergleichInput)), fall.id).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(nutzeransicht({ status: "fehlend", fehlend: ["x"] })).toBeNull();
  });

  it("erbvergleichFuerNutzer() liefert gesperrt nur { gesperrt, grund } – auch mit gesetztem Schalter", () => {
    vi.stubEnv("AMANAH_ERBVERGLEICH", "true");
    try {
      for (const fall of faelle.faelle) {
        const r = erbvergleichFuerNutzer(fall.input as unknown as ErbvergleichInput);
        expect(r, fall.id).toEqual({ gesperrt: true, grund: "gesperrt" });
      }
      expect(erbvergleichFuerNutzer({} as ErbvergleichInput)).toEqual({ gesperrt: true, grund: "fehlende_angaben" });
      // NP2-4: null, undefined and nonsense never throw.
      for (const unsinn of [null, undefined, 42, "x", [], true]) {
        expect(erbvergleichFuerNutzer(unsinn as never), String(unsinn)).toEqual({ gesperrt: true, grund: "eingabefehler" });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("erbvergleichIntern() nur mit Prüfkontext UND aktivem Prüf-Token – unabhängig von NODE_ENV und VITEST (NP2-3)", () => {
    const fall = base({ kinder: [kind("s", "m")] });
    expect(() => erbvergleichIntern(fall, undefined as never)).toThrow(/Prüfkontext/);
    expect(() => erbvergleichIntern(fall, { zweck: "anzeige" } as never)).toThrow(/Prüfkontext/);
    pruefkontextAus();
    vi.stubEnv("VITEST", "true"); // VITEST alone must not open anything
    try {
      expect(() => erbvergleichIntern(fall, { zweck: "pruefung" })).toThrow(/nicht aktiv/);
    } finally {
      vi.unstubAllEnvs();
      pruefkontextAn();
    }
  });

  it("NP2-1: Direktaufrufe der inneren Rechenfunktionen liefern in der Produktion ohne Prüfkontext keine Zahlen", () => {
    const fall = base({ kinder: [kind("s", "m")] });
    pruefkontextAus();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AMANAH_ERBVERGLEICH", "true");
    try {
      expect(() => vergleicheDirekt(fall)).toThrow(/gesperrt/);
      expect(() => berechneDeutsch(fall)).toThrow(/gesperrt/);
      expect(() => berechneFaraidSeite(fall)).toThrow(/gesperrt/);
      expect(erbvergleichFuerNutzer(fall)).toEqual({ gesperrt: true, grund: "gesperrt" });
    } finally {
      vi.unstubAllEnvs();
      pruefkontextAn();
    }
  });
});

describe("Kanzleifall 3 – dauerhafter Regressionstest (Owner-Vorgabe)", () => {
  it("Ausschlussfall: islamisch Fachprüfung nötig; intern güterrechtliche Lösung und Kinderpflichtteil 3/16", () => {
    const r = ergebnis(
      vergleiche(base({ ehegatten: [{ id: "ehefrau", sex: "f", otherReligion: true }], gueterstand: "zugewinngemeinschaft", kinder: [kind("sohn", "m"), kind("tochter", "f")] }))
    );
    expect(r.deutsch.status).toBe("berechnet");
    expect(r.islamisch.status).toBe("fachpruefung_noetig");
    expect(r.islamisch.anteile).toEqual({});
    expect(r.zeilen.every((z) => z.beiTestamentNachIslam.art === "nicht_bewertet")).toBe(true);
    const intern = r.pruefszenarioInternePruefwerte!;
    const zeile = (id: string) => intern.zeilen.find((z) => z.personId === id)!;
    expect(zeile("ehefrau").beiTestamentNachIslam).toEqual({ art: "gueterrechtliche_loesung", kleinerPflichtteil: expect.anything() });
    const f = zeile("ehefrau").beiTestamentNachIslam;
    if (f.art === "gueterrechtliche_loesung") expect(t(f.kleinerPflichtteil)).toBe("1/8");
    expect(t(zeile("sohn").pflichtteil!)).toBe("3/16");
    expect(t(zeile("tochter").pflichtteil!)).toBe("3/16");
    expect(intern.konflikte.map((k) => k.code)).toContain("GUETERRECHTLICHE_LOESUNG");
    expect(erbvergleichFuerNutzer(base({ ehegatten: [{ id: "ehefrau", sex: "f", otherReligion: true }], gueterstand: "zugewinngemeinschaft", kinder: [kind("sohn", "m"), kind("tochter", "f")] }))).toEqual({ gesperrt: true, grund: "gesperrt" });
  });
});

describe("NP-4/NP-5: Eingabeprüfung", () => {
  it("unbekannter Güterstand → eingabefehler", () => {
    const r = vergleiche(base({ ehegatten: [ehefrau], gueterstand: "foo" as never, kinder: [kind("s", "m")] }));
    expect(r).toEqual({ status: "eingabefehler", fehler: ["Unbekannter Güterstand: foo"] });
  });

  it("fehlende Religionsangabe einer lebenden Person → fehlend", () => {
    const r = vergleiche(base({ kinder: [{ id: "s", sex: "m", alive: true, children: [] }], mutter: { id: "mutter", alive: true } }));
    expect(r.status).toBe("fehlend");
    if (r.status === "fehlend") expect(r.fehlend).toEqual(["Religion von mutter (gleich oder anders als die verstorbene Person)", "Religion von s (gleich oder anders als die verstorbene Person)"]);
  });

  it("Ehegatte ohne ID und fehlerhafte Großeltern-Struktur → eingabefehler statt TypeError", () => {
    expect(vergleiche(base({ ehegatten: [{ sex: "f", otherReligion: false } as never], gueterstand: "zugewinngemeinschaft", kinder: [kind("s", "m")] })).status).toBe("eingabefehler");
    expect(() => vergleiche(base({ kinder: [kind("s", "m")], grosseltern: { vaeterlich: {} } as never }))).not.toThrow();
    expect(vergleiche(base({ kinder: [kind("s", "m")], grosseltern: { vaeterlich: {} } as never })).status).toBe("eingabefehler");
    const r = vergleiche(
      base({ kinder: [kind("s", "m")], grosseltern: { vaeterlich: { grossvater: { id: "a" } as never, grossmutter: { id: "b", alive: false }, gemeinsameAbkoemmlinge: [] }, muetterlich: { grossvater: { id: "c", alive: false }, grossmutter: { id: "d", alive: false }, gemeinsameAbkoemmlinge: [] } } })
    );
    expect(r.status).toBe("fehlend");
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
    expect(darfAngezeigtWerden(fall)).toBe(false);
  });

  it("verlangt passende Version beider Prüfvermerke und ein geprüftes Regelwerk", () => {
    expect(isErbvergleichDisplayable(true, { kanzlei: p }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: { ...p, version: "0.0.1" } }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: p })).toBe(false); // Regelwerk ungeprüft
    expect(isErbvergleichDisplayable(false, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    expect(isErbvergleichDisplayable(true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(true);
  });

  it("sperrt je Fall: nur deutsch und islamisch „berechnet“; Nutzeransicht ohne Pflichtteilszahlen", () => {
    // Pure check with simulated values; the central functions accept no such parameters (NP2-1).
    expect(freigabeFuer(fall, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(true);
    const sonderfall = ergebnis(vergleiche(base({ kinder: [kind("s", "m")], ausschlusskriterien: alleAk(["AK-13"]) })));
    expect(freigabeFuer(sonderfall, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    const fehlend = vergleiche({} as ErbvergleichInput);
    expect(freigabeFuer(fehlend, true, { kanzlei: p, fachperson: p }, geprueftesRegelwerk)).toBe(false);
    expect(nutzeransicht.length).toBe(1);
    expect(darfAngezeigtWerden.length).toBe(1);
    const ansicht = nutzerfelder(fall);
    expect(Object.keys(ansicht.zeilen[0]).sort()).toEqual(["gesetzlich", "islamisch", "personId", "rolle"]);
    expect(JSON.stringify(ansicht)).not.toMatch(/pflichtteil"|beiTestament|zusatzpflichtteil|intern|pruefszenario/);
    expect(nutzeransicht(sonderfall)).toBeNull();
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
