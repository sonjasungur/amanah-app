import { describe, expect, it } from "vitest";
import faelle from "./fixtures/erbvergleich-musterfaelle.json";
import "./helpers/erbvergleich-pruefkontext";
import { erbvergleichIntern } from "@/lib/erbvergleich/intern";
import type { ErbvergleichInput, TestamentFolge, VergleichsZeile } from "@/lib/erbvergleich/types";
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
  const ergebnis = erbvergleichIntern(fall.input as unknown as ErbvergleichInput, { zweck: "pruefung" });
  if (ergebnis.status !== "ergebnis") throw new Error(`${fall.id}: ${JSON.stringify(ergebnis)}`);
  const r = ergebnis;
  const e = fall.erwartet as typeof fall.erwartet & {
    islamisch: { internePruefwerte?: Record<string, string> };
    testament?: Record<string, string>;
    ausschlagung?: Record<string, string>;
    intern?: { konflikte: string[]; testament: Record<string, string> };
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
    const vergleicheFolge = (wer: string, f: TestamentFolge | undefined, erwartung: string, pflichtteil: Fraction | null) => {
      const [art, quote] = erwartung.trim().split(" ");
      expect(f?.art, wer).toBe(art);
      if (quote && f) {
        // "ueber_pflichtteil 3/16": compares with the Pflichtteil of the row.
        const q = "quote" in f ? f.quote : "kleinerPflichtteil" in f ? f.kleinerPflichtteil : pflichtteil;
        expect(q && t(q), wer).toBe(quote);
      }
    };
    const pruefeTestament = (zeilen: VergleichsZeile[], erwartet: Record<string, string> | undefined, wo: string) => {
      for (const [person, erwartung] of Object.entries(erwartet ?? {})) {
        const zeile = zeilen.find((z) => z.personId === person);
        expect(zeile, `${wo} ${person}`).toBeDefined();
        vergleicheFolge(`${wo} ${person}`, zeile!.beiTestamentNachIslam, erwartung, zeile!.pflichtteil);
      }
    };
    pruefeTestament(r.zeilen, e.testament, "Testament");
    // NP-1: "<ohne Anwachsung> | <mit Anwachsung>"
    for (const [person, erwartung] of Object.entries(e.ausschlagung ?? {})) {
      const zeile = r.zeilen.find((z) => z.personId === person)!;
      const [ohne, mit] = erwartung.split("|");
      vergleicheFolge(`${person} ohne Anwachsung`, zeile.pruefszenarioAusschlagung?.ohneAnwachsung, ohne, null);
      vergleicheFolge(`${person} mit Anwachsung`, zeile.pruefszenarioAusschlagung?.mitAnwachsung, mit, null);
    }
    // M8/NP-2: the "disclaimer" variant exists exactly when an inheriting spouse lives in Zugewinngemeinschaft.
    expect(r.zeilen.some((z) => z.pruefszenarioAusschlagung), "Ausschlagungsvariante").toBe(e.ausschlagungsvariante);
    // NP-6: internal review evaluation (never shown to users).
    if (e.intern) {
      expect(r.pruefszenarioInternePruefwerte, "interne Prüfung").toBeDefined();
      expect(r.pruefszenarioInternePruefwerte!.konflikte.map((k) => k.code).sort()).toEqual([...e.intern.konflikte].sort());
      pruefeTestament(r.pruefszenarioInternePruefwerte!.zeilen, e.intern.testament, "intern");
    } else {
      expect(r.pruefszenarioInternePruefwerte).toBeUndefined();
    }
  });

  it("jeder Konflikt und jeder Rechenschritt trägt Regel-IDs", () => {
    for (const k of r.konflikte) expect(k.ruleIds.length).toBeGreaterThan(0);
    for (const s of r.schritte) expect(s.ruleIds.length, s.text).toBeGreaterThan(0);
  });
});
