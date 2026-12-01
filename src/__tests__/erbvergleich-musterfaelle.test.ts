import { describe, expect, it } from "vitest";
import faelle from "./fixtures/erbvergleich-musterfaelle.json";
import { vergleiche, type ErbvergleichInput } from "@/lib/erbvergleich";
import { toString as t, type Fraction } from "@/lib/inheritance/fraction";

/**
 * R4: 40 Musterfälle (src/__tests__/fixtures/erbvergleich-musterfaelle.json). Each expectation was calculated by hand; the
 * derivation is in the field "rechenweg". UNGEPRÜFT – Entwurf zur anwaltlichen und fachlichen Prüfung.
 */
type Fall = (typeof faelle.faelle)[number];

const asText = (rec: Record<string, Fraction>) => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, t(v)]));

describe("R4 Musterfälle – Umfang", () => {
  it("enthält 40 Fälle mit eindeutigen IDs, davon mindestens 10 Ausschluss-/Sonderfälle und die 3 Kanzleifälle", () => {
    expect(faelle.faelle).toHaveLength(40);
    expect(new Set(faelle.faelle.map((f) => f.id)).size).toBe(40);
    expect(faelle.faelle.filter((f) => f.kategorie === "ausschluss" || f.kategorie === "sonderfall").length).toBeGreaterThanOrEqual(10);
    expect(faelle.faelle.filter((f) => f.kategorie === "kanzlei").map((f) => f.id)).toEqual(["MF-01", "MF-02", "MF-03"]);
    for (const f of faelle.faelle) expect(f.rechenweg.length, f.id).toBeGreaterThan(20);
  });
});

describe.each(faelle.faelle.map((f) => [f.id, f] as [string, Fall]))("%s", (_id, fall) => {
  const ergebnis = vergleiche(fall.input as unknown as ErbvergleichInput);
  if (ergebnis.status !== "ergebnis") throw new Error(`${fall.id}: ${JSON.stringify(ergebnis)}`);
  const r = ergebnis;
  const e = fall.erwartet as typeof fall.erwartet & {
    islamisch: { internePruefwerte?: Record<string, string> };
    testament?: Record<string, string>;
    ausschlagung?: Record<string, string>;
  };

  it(`deutsch: ${fall.titel}`, () => {
    expect(r.deutsch.status).toBe(e.deutsch.status);
    expect(asText(r.deutsch.anteile)).toEqual(e.deutsch.anteile);
    expect(asText(r.deutsch.pflichtteile)).toEqual(e.deutsch.pflichtteile);
    expect(r.deutsch.ausschluesse).toEqual([...e.deutsch.ausschluesse].sort());
  });

  it("islamisch", () => {
    expect(r.islamisch.status).toBe(e.islamisch.status);
    expect(asText(r.islamisch.anteile)).toEqual(e.islamisch.anteile);
    expect(r.islamisch.awl).toBe(e.islamisch.awl);
    const regeln = [...new Set(r.islamisch.fachpruefung.flatMap((f) => f.ruleIds))].sort();
    expect(regeln).toEqual([...e.islamisch.fachpruefungRegeln].sort());
    expect(asText(r.islamisch.internePruefwerte)).toEqual(e.islamisch.internePruefwerte ?? {});
  });

  it("Konflikte und Testamentsfolgen", () => {
    expect(r.konflikte.map((k) => k.code).sort()).toEqual([...e.konflikte].sort());
    const pruefe = (erwartet: Record<string, string> | undefined, feld: "beiTestamentNachIslam" | "beiAusschlagungDesEhegatten") => {
      for (const [person, erwartung] of Object.entries(erwartet ?? {})) {
        const zeile = r.zeilen.find((z) => z.personId === person);
        expect(zeile, person).toBeDefined();
        const [art, quote] = erwartung.split(" ");
        const f = zeile![feld];
        expect(f?.art, `${person} ${feld}`).toBe(art);
        if (quote && f) {
          // "ueber_pflichtteil 3/16": compares with the Pflichtteil of that variant.
          const q = "quote" in f ? f.quote : "kleinerPflichtteil" in f ? f.kleinerPflichtteil : undefined;
          if (q) expect(t(q), person).toBe(quote);
        }
      }
    };
    pruefe(e.testament, "beiTestamentNachIslam");
    pruefe(e.ausschlagung, "beiAusschlagungDesEhegatten");
    // M8: the "disclaimer" variant exists exactly when the spouse (Zugewinngemeinschaft) is below the large Pflichtteil.
    expect(r.zeilen.some((z) => z.beiAusschlagungDesEhegatten), "Ausschlagungsvariante").toBe(e.ausschlagungsvariante);
  });

  it("jeder Konflikt und jeder Rechenschritt trägt Regel-IDs", () => {
    for (const k of r.konflikte) expect(k.ruleIds.length).toBeGreaterThan(0);
    for (const s of r.schritte) expect(s.ruleIds.length, s.text).toBeGreaterThan(0);
  });
});
