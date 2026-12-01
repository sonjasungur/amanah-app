import { describe, expect, it } from "vitest";
import {
  AUSSCHLUSSKRITERIEN,
  berechneDeutsch,
  ERBVERGLEICH_PRUEFUNG,
  isErbvergleichDisplayable,
  isErbvergleichEnabled,
  type ErbvergleichInput,
} from "@/lib/erbvergleich";
import { add, ONE, ZERO, compare, toString as t, type Fraction } from "@/lib/inheritance/fraction";
import { calculateFaraid } from "@/lib/inheritance/calculate";
import type { FaraidCaseInput } from "@/lib/inheritance/types";

const kind = (id: string, sex: "m" | "f", alive = true, children: ErbvergleichInput["kinder"] = []) => ({ id, sex, alive, children });
const base: ErbvergleichInput = { erblasser: { sex: "m" }, ehegatten: [], kinder: [] };
const summe = (r: Record<string, Fraction>) => Object.values(r).reduce(add, ZERO);

describe("berechneDeutsch", () => {
  it("verteilt rekursiv nach Stämmen (Urenkel)", () => {
    const r = berechneDeutsch({ ...base, kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m", false, [kind("b11", "f"), kind("b12", "m")]), kind("b2", "f")])] });
    expect(Object.fromEntries(Object.entries(r.anteile).map(([k, v]) => [k, t(v)]))).toEqual({ a: "1/2", b11: "1/8", b12: "1/8", b2: "1/4" });
  });

  it("ein vorverstorbenes Kind ohne Abkömmlinge zählt nicht als Stamm", () => {
    const r = berechneDeutsch({ ...base, kinder: [kind("a", "m"), kind("b", "f", false)] });
    expect(t(r.anteile.a)).toBe("1");
  });

  it("Summe der Anteile ist immer genau 1, wenn berechnet", () => {
    const faelle: ErbvergleichInput[] = [
      { ...base, ehegatten: [{ id: "e" }], gueterstand: "zugewinngemeinschaft", kinder: [kind("a", "m"), kind("b", "f"), kind("c", "f")] },
      { ...base, ehegatten: [{ id: "e" }], gueterstand: "guetertrennung", kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m"), kind("b2", "m")])] },
      { ...base, ehegatten: [{ id: "e" }], gueterstand: "zugewinngemeinschaft", mutter: { id: "mutter", alive: true }, geschwister: [{ ...kind("x", "m"), seite: "muetterlich" }, { ...kind("y", "f"), seite: "vaeterlich" }] },
    ];
    for (const f of faelle) {
      const r = berechneDeutsch(f);
      expect(r.status).toBe("berechnet");
      expect(compare(summe(r.anteile), ONE)).toBe(0);
    }
  });

  // Annahme laut R1-020 („Unsicherheit“): Literatur nicht geprüft – Prüfpunkt Kanzlei.
  it("Gütertrennung: vorverstorbenes Kind mit Abkömmlingen zählt als Kind (§ 1931 Abs. 4 i. V. m. § 1924 Abs. 3)", () => {
    const r = berechneDeutsch({ ...base, ehegatten: [{ id: "e" }], gueterstand: "guetertrennung", kinder: [kind("a", "m"), kind("b", "f", false, [kind("b1", "m")])] });
    expect(t(r.anteile.e)).toBe("1/3");
    expect(t(r.anteile.b1)).toBe("1/3");
  });

  it("kleiner Pflichtteil: ohne Erhöhung erhalten Kinder 3/(8n)", () => {
    const r = berechneDeutsch({ ...base, ehegatten: [{ id: "e" }], gueterstand: "zugewinngemeinschaft", kinder: [kind("a", "m"), kind("b", "f"), kind("c", "f")] }, { ohneZugewinnErhoehung: true });
    expect(t(r.pflichtteile.e)).toBe("1/8");
    expect(t(r.pflichtteile.a)).toBe("1/8"); // 3/(8·3)
  });

  it("Geschwister und Großeltern sind nie pflichtteilsberechtigt", () => {
    const r = berechneDeutsch({ ...base, geschwister: [{ ...kind("x", "m"), seite: "voll" }] });
    expect(t(r.anteile.x)).toBe("1");
    expect(r.pflichtteile).toEqual({});
  });

  it("Erbrecht des Staates / vierte Ordnung wird nicht berechnet", () => {
    const leer = { grossvater: { id: "g1", alive: false }, grossmutter: { id: "g2", alive: false }, gemeinsameAbkoemmlinge: [] };
    const r = berechneDeutsch({ ...base, grosseltern: { vaeterlich: leer, muetterlich: { ...leer, grossvater: { id: "g3", alive: false }, grossmutter: { id: "g4", alive: false } } } });
    expect(r.status).toBe("nicht_berechenbar");
    expect(r.ordnung).toBe(4);
  });

  it("jedes Ausschlusskriterium ist mit R1-Regeln hinterlegt", () => {
    expect(Object.keys(AUSSCHLUSSKRITERIEN)).toHaveLength(28);
    for (const ak of Object.values(AUSSCHLUSSKRITERIEN)) expect(ak.ruleIds.every((id) => /^R1-\d{3}$/.test(id))).toBe(true);
  });
});

describe("Schalter", () => {
  it("ist ohne Umgebungsvariable aus und ohne eingetragene Prüfungen nie anzeigbar", () => {
    expect(isErbvergleichEnabled({})).toBe(false);
    expect(isErbvergleichEnabled({ AMANAH_ERBVERGLEICH: "true" })).toBe(true);
    expect(isErbvergleichDisplayable(true)).toBe(false);
    expect(ERBVERGLEICH_PRUEFUNG).toEqual({});
    const p = { name: "X", datum: "2026-12-01", version: "0.1.0" };
    expect(isErbvergleichDisplayable(true, { kanzlei: p })).toBe(false);
    expect(isErbvergleichDisplayable(false, { kanzlei: p, fachperson: p })).toBe(false);
  });
});

describe("Korrekturen R2 §4 (A1, A2, A5)", () => {
  const fb: FaraidCaseInput = { deceasedGender: "male", wives: 0, husband: false, sons: 0, daughters: 0, father: false, mother: false, siblings: 0, grandparents: false, sonsChildren: false, differentReligionHeirs: false, nonBiologicalChildren: false, otherSpecialCircumstances: false };

  it("A2: ʿUmariyyatān bleibt gesperrt, Begründung nennt die Übereinstimmung der vier Schulen (R2-080)", () => {
    const r = calculateFaraid({ ...fb, wives: 1, father: true, mother: true });
    expect(r.status).toBe("blocked");
    if (r.status === "blocked") {
      expect(r.reasons.join(" ")).toContain("R2-080");
      expect(r.reasons.join(" ")).not.toContain("unterschiedlichen Lehrmeinungen");
    }
  });

  it("A5: ʿAwl-Schritt verweist auf R2-063", () => {
    const r = calculateFaraid({ ...fb, deceasedGender: "female", husband: true, daughters: 2, father: true, mother: true });
    if (r.status !== "calculated") throw new Error("blocked");
    const awl = r.steps.find((s) => s.heir === "all")!;
    expect(awl.ruleIds).toEqual(["R2-063"]);
    expect(awl.rule).toContain("R2-063");
  });

  it("A1: Mutterregel nennt die Geschwister korrekt; jeder Schritt trägt eine R2-ID", () => {
    const r = calculateFaraid({ ...fb, father: true, mother: true });
    if (r.status !== "calculated") throw new Error("blocked");
    expect(r.steps.find((s) => s.heir === "mother")!.rule).toBe("Mutter ohne Kinder und ohne zwei oder mehr Geschwister: 1/3");
    for (const s of r.steps) expect(s.ruleIds?.length).toBeGreaterThan(0);
    // Siblings with children present: mother stays 1/6 (unchanged result).
    const r2 = calculateFaraid({ ...fb, sons: 1, mother: true, siblings: 2 });
    if (r2.status !== "calculated") throw new Error("blocked");
    expect(t(r2.shares.find((s) => s.heir === "mother")!.groupShare)).toBe("1/6");
  });
});
