import "server-only";
import { compare, div, isZero, ONE, sub, ZERO, type Fraction } from "@/lib/inheritance/fraction";
import { berechneDeutsch, MUTTER_ID, VATER_ID } from "./deutsch";
import { berechneFaraidSeite, lebendeAndersglaeubige } from "./faraid-seite";
import { pruefeEingabe } from "./pruefung";
import type { Abkoemmling, Bewertung, DeutschesErgebnis, ErbvergleichErgebnis, ErbvergleichInput, FaraidSeite, Konflikt, TestamentFolge, VergleichsZeile } from "../types";

import { ERBVERGLEICH_VERSION } from "./version";
import { pruefeRechenfreigabe } from "./schalter";

export { ERBVERGLEICH_VERSION };

function rollen(input: ErbvergleichInput): Map<string, string> {
  const r = new Map<string, string>();
  for (const e of input.ehegatten) r.set(e.id, input.erblasser.sex === "m" ? "Ehefrau" : "Ehemann");
  const abk = (ps: Abkoemmling[], stufe: number, prefix: string) => {
    for (const p of ps) {
      const name = stufe === 0 ? (p.sex === "m" ? "Sohn" : "Tochter") : `${p.sex === "m" ? "Enkel" : "Enkelin"}${stufe > 1 ? ` (${stufe + 1}. Generation)` : ""} über ${prefix}`;
      r.set(p.id, name);
      abk(p.children ?? [], stufe + 1, stufe === 0 ? p.id : prefix);
    }
  };
  abk(input.kinder, 0, "");
  r.set(input.vater?.id ?? VATER_ID, "Vater");
  r.set(input.mutter?.id ?? MUTTER_ID, "Mutter");
  for (const g of input.geschwister ?? []) {
    r.set(g.id, `${g.sex === "m" ? "Bruder" : "Schwester"} (${g.seite === "voll" ? "vollbürtig" : g.seite === "vaeterlich" ? "väterlicherseits" : "mütterlicherseits"})`);
    for (const c of g.children ?? []) r.set(c.id, `Kind von ${g.id}`);
  }
  const gp = input.grosseltern;
  if (gp) {
    for (const [seite, paar] of [["väterlich", gp.vaeterlich], ["mütterlich", gp.muetterlich]] as const) {
      r.set(paar.grossvater.id, `Großvater ${seite}`);
      r.set(paar.grossmutter.id, `Großmutter ${seite}`);
      for (const a of [...paar.gemeinsameAbkoemmlinge, ...(paar.nurGrossvater ?? []), ...(paar.nurGrossmutter ?? [])]) r.set(a.id, `Abkömmling der Großeltern ${seite}`);
    }
  }
  return r;
}

const gt0 = (f: Fraction | undefined) => Boolean(f && compare(f, ZERO) > 0);

function folgeFuer(t: Fraction | null, g: Fraction | null, pt: Fraction | null, ehegatteGueterrechtlich: boolean): TestamentFolge {
  if (t === null || g === null) return { art: "nicht_bewertet" };
  if (pt) {
    if (ehegatteGueterrechtlich) return { art: "gueterrechtliche_loesung", kleinerPflichtteil: pt };
    if (isZero(t)) return { art: "pflichtteil_enterbt", quote: pt };
    if (compare(t, pt) < 0) return { art: "zusatzpflichtteil", quote: sub(pt, t) };
    return { art: "ueber_pflichtteil" };
  }
  return gt0(t) && isZero(g) ? { art: "nur_durch_testament" } : { art: "kein_pflichtteilsrecht" };
}

/** One evaluation of a set of farāʾiḍ shares against the German result (used for users' cases and for internal review values). */
function bewerte(input: ErbvergleichInput, deutsch: DeutschesErgebnis, klein: DeutschesErgebnis | undefined, islamisch: FaraidSeite, tMap: Record<string, Fraction> | null, rolle: Map<string, string>): Bewertung {
  const konflikte: Konflikt[] = [];
  const ehegatte = input.ehegatten.length === 1 ? input.ehegatten[0] : undefined;
  const islamBerechnet = tMap !== null;
  const anteile = tMap ?? {};
  const deutschBerechnet = deutsch.status !== "nicht_berechenbar";

  // A spouse in Zugewinngemeinschaft who receives nothing triggers § 1371 Abs. 2 (güterrechtliche Lösung).
  const ehegatteLeer = Boolean(ehegatte && islamBerechnet && !gt0(anteile[ehegatte.id]));
  const kleinerModus = Boolean(deutschBerechnet && ehegatteLeer && klein);
  const ptBasis = kleinerModus && klein ? klein : deutsch;

  // NP-1/NP-2: a spouse in Zugewinngemeinschaft who inherits may always disclaim (§ 1371 Abs. 3) and claim the
  // Zugewinnausgleich plus the small Pflichtteil; the other Pflichtteile then follow from the non-increased share.
  // What happens to the disclaimed share depends on the will (Ersatzerbe § 2096, Anwachsung § 2094) – both variants.
  const tE = ehegatte && islamBerechnet ? anteile[ehegatte.id] : undefined;
  const ausschlagung = Boolean(!kleinerModus && klein && ehegatte && tE && gt0(tE));
  const rest = ausschlagung && tE ? sub(ONE, tE) : ONE;

  const ids = [...new Set([...Object.keys(deutsch.anteile), ...Object.keys(anteile), ...islamisch.ausgeschlossenWegenReligion])];
  const zeilen: VergleichsZeile[] = ids.map((id) => {
    const t = islamBerechnet ? (anteile[id] ?? ZERO) : null;
    const g = deutschBerechnet ? (deutsch.anteile[id] ?? ZERO) : null;
    const pt = deutschBerechnet ? (ptBasis.pflichtteile[id] ?? null) : null;
    const istEhegatte = Boolean(ehegatte && id === ehegatte.id);
    const zeile: VergleichsZeile = { personId: id, rolle: rolle.get(id) ?? id, islamisch: t, gesetzlich: g, pflichtteil: pt, beiTestamentNachIslam: folgeFuer(t, g, pt, kleinerModus && istEhegatte) };
    if (ausschlagung && klein && t) {
      const ptK = klein.pflichtteile[id] ?? null;
      zeile.pruefszenarioAusschlagung = istEhegatte
        ? { ohneAnwachsung: folgeFuer(t, g, ptK, true), mitAnwachsung: folgeFuer(t, g, ptK, true) }
        : { ohneAnwachsung: folgeFuer(t, g, ptK, false), mitAnwachsung: folgeFuer(isZero(t) ? t : div(t, rest), g, ptK, false) };
    }
    return zeile;
  });

  const nach = (art: TestamentFolge["art"]) => zeilen.filter((z) => z.beiTestamentNachIslam.art === art).map((z) => z.personId);
  const unter = nach("zusatzpflichtteil");
  if (unter.length) konflikte.push({ code: "UNTER_PFLICHTTEIL", personIds: unter, text: "Islamischer Anteil unter dem Pflichtteil: Zusatzpflichtteil (§ 2305 BGB) möglich.", ruleIds: ["R1-032", "R1-028", "R1-019"] });
  const enterbt = nach("pflichtteil_enterbt");
  if (enterbt.length) konflikte.push({ code: "ENTERBT_PFLICHTTEIL", personIds: enterbt, text: "Pflichtteilsberechtigte Person erhält islamisch nichts: voller Pflichtteil (§ 2303 BGB).", ruleIds: ["R1-028", "R1-042"] });
  const gl = nach("gueterrechtliche_loesung");
  if (gl.length) {
    konflikte.push({
      code: "GUETERRECHTLICHE_LOESUNG",
      personIds: gl,
      text: "Ehegatte bei Zugewinngemeinschaft weder Erbe noch Vermächtnisnehmer: Zugewinnausgleich nach § 1371 Abs. 2 BGB (ohne Vermögensdaten nicht bezifferbar) und kleiner Pflichtteil; Pflichtteile der übrigen nach dem nicht erhöhten Ehegattenerbteil.",
      ruleIds: ["R1-016", "R1-017", "R1-018"],
    });
  }
  const unterArt = (f?: TestamentFolge) => f?.art === "zusatzpflichtteil" || f?.art === "pflichtteil_enterbt";
  const betroffen = zeilen.filter((z) => z.personId !== ehegatte?.id && z.beiTestamentNachIslam.art === "ueber_pflichtteil" && unterArt(z.pruefszenarioAusschlagung?.ohneAnwachsung));
  if (betroffen.length) {
    const auchMit = betroffen.filter((z) => unterArt(z.pruefszenarioAusschlagung?.mitAnwachsung)).map((z) => z.personId);
    konflikte.push({
      code: "UNTER_PFLICHTTEIL_BEI_AUSSCHLAGUNG",
      personIds: betroffen.map((z) => z.personId),
      text:
        "Schlägt der Ehegatte (Zugewinngemeinschaft) aus, steigen die übrigen Pflichtteile (nicht erhöhter Ehegattenerbteil). Diese Personen können dann unter ihrem Pflichtteil liegen – abhängig davon, ob der ausgeschlagene Erbteil einem Ersatzerben zufällt oder den übrigen Erben anwächst (§§ 2094, 2096 BGB) und wie der angewachsene Teil bei § 2305 BGB zählt (Kanzleifrage). Ein dritter Weg – Anwachsung ausgeschlossen und kein Ersatzerbe, der Teil fällt an die gesetzlichen Erben – ist für die übrigen günstiger; „ohne Anwachsung“ ist die Untergrenze. " +
        (auchMit.length ? `Auch mit Anwachsung darunter: ${auchMit.join(", ")}.` : "Mit Anwachsung lägen sie darüber."),
      ruleIds: ["R1-017", "R1-016", "R1-032", "R1-047", "R1-048"],
    });
  }
  const andersglaeubig = lebendeAndersglaeubige(input);
  if (andersglaeubig.length) {
    konflikte.push({
      code: "ERBHINDERNIS_RELIGION",
      personIds: andersglaeubig,
      text: "Religionsverschiedenheit: islamisch Erbhindernis, nach deutschem Recht ohne Bedeutung; Pflichtteil bleibt, religionsbezogene Gestaltung wirft § 138 BGB auf.",
      ruleIds: ["R2-070", "R1-042", "R1-080", "R1-095"],
    });
  }
  if (islamBerechnet && deutschBerechnet) {
    const eltern = [input.vater?.id ?? VATER_ID, input.mutter?.id ?? MUTTER_ID].filter((id) => gt0(anteile[id]) && !gt0(deutsch.anteile[id]));
    if (eltern.length && deutsch.ordnung === 1) {
      konflikte.push({ code: "ELTERN_NEBEN_KINDERN", personIds: eltern, text: "Eltern erben islamisch neben Kindern, gesetzlich nicht (§ 1930 BGB) und ohne Pflichtteil: nur durch Testament.", ruleIds: ["R2-035", "R2-036", "R1-002", "R1-029"] });
    }
    const soehne = input.kinder.filter((k) => k.sex === "m" && gt0(anteile[k.id]));
    const toechter = input.kinder.filter((k) => k.sex === "f" && gt0(anteile[k.id]));
    if (soehne.length && toechter.length) {
      konflikte.push({ code: "SOHN_TOCHTER_2_ZU_1", personIds: [...soehne, ...toechter].map((k) => k.id), text: "Sohn erhält islamisch das Doppelte der Tochter; gesetzlich gleiche Teile. Testamentarisch zulässig, Pflichtteil bleibt.", ruleIds: ["R2-033", "R1-003", "R1-079"] });
    }
    if (ehegatte && !islamisch.ausgeschlossenWegenReligion.includes(ehegatte.id)) {
      const ti = anteile[ehegatte.id] ?? ZERO;
      const gi = deutsch.anteile[ehegatte.id] ?? ZERO;
      if (compare(ti, gi) !== 0) {
        konflikte.push({ code: "EHEGATTE_ABWEICHUNG", personIds: [ehegatte.id], text: "Ehegattenanteil islamisch und gesetzlich verschieden.", ruleIds: [input.erblasser.sex === "m" ? "R2-031" : "R2-030", "R1-013", input.gueterstand === "guetertrennung" ? "R1-020" : "R1-014"] });
      }
    }
  }
  if (deutschBerechnet) {
    const kinderIds = new Set(input.kinder.map((k) => k.id));
    const enkel = Object.keys(deutsch.anteile).filter((id) => !kinderIds.has(id) && (rolle.get(id) ?? "").startsWith("Enkel"));
    if (enkel.length) konflikte.push({ code: "ENKEL_REPRAESENTATION", personIds: enkel, text: "Enkel über ein vorverstorbenes Kind erben gesetzlich (Eintrittsrecht); islamisch nur eingeschränkt (Sohneskinder) oder als ḏawū l-arḥām.", ruleIds: ["R1-003", "R2-034", "R2-065"] });
    const geschw = (input.geschwister ?? []).map((g) => g.id).filter((id) => gt0(deutsch.anteile[id]) || (islamBerechnet && gt0(anteile[id])));
    if (geschw.length) konflikte.push({ code: "GESCHWISTER_ABWEICHUNG", personIds: geschw, text: "Geschwister erben gesetzlich in der zweiten Ordnung nach Stämmen; islamisch nach Art der Geschwister, oft ausgeschlossen (Vater, Sohn).", ruleIds: ["R1-006", "R2-039", "R2-040", "R2-041", "R2-060"] });
  }
  if (islamisch.fachpruefung.some((f) => f.ruleIds.includes("R2-064"))) {
    konflikte.push({ code: "BRUCHTEILE_GEHEN_NICHT_AUF", personIds: [], text: "Islamische Quoten ergeben ohne Radd nicht 1: im Testament droht § 2088 BGB (Rest gesetzlich), wenn die Eingesetzten nicht ausdrücklich alleinige Erben sind.", ruleIds: ["R2-064", "R1-046"] });
  }
  return { zeilen, konflikte };
}

/**
 * Compares German statutory succession with farāʾiḍ – for the INTERNAL review package only. Checks the input first:
 * malformed input → "eingabefehler", unanswered or contradictory facts → "fehlend" (never treated as "no").
 * The only path towards users is nutzeransicht() in schalter.ts, which enforces the lock itself (Fable NP-3).
 */
export function vergleiche(input: ErbvergleichInput): ErbvergleichErgebnis {
  // NP2-1: central runtime lock – computes only in the test review context or when the global lock is open.
  pruefeRechenfreigabe();
  const { fehler, fehlend } = pruefeEingabe(input);
  if (fehler.length) return { status: "eingabefehler", fehler };
  if (fehlend.length) return { status: "fehlend", fehlend };

  const deutsch = berechneDeutsch(input);
  const islamisch = berechneFaraidSeite(input);
  const rolle = rollen(input);
  const ehegatte = input.ehegatten.length === 1 ? input.ehegatten[0] : undefined;
  const klein = deutsch.status !== "nicht_berechenbar" && ehegatte && input.gueterstand === "zugewinngemeinschaft" ? berechneDeutsch(input, { ohneZugewinnErhoehung: true }) : undefined;

  const haupt = bewerte(input, deutsch, klein, islamisch, islamisch.status === "berechnet" ? islamisch.anteile : null, rolle);
  // NP-6: cases needing review (e.g. Kanzlei case 3) are also evaluated with the internal review values, so the
  // reviewers see the German consequences (güterrechtliche Lösung, Pflichtteil 3/16) – never shown to users.
  const intern = islamisch.status !== "berechnet" && Object.keys(islamisch.internePruefwerte).length > 0 ? bewerte(input, deutsch, klein, islamisch, islamisch.internePruefwerte, rolle) : undefined;

  return {
    status: "ergebnis",
    version: ERBVERGLEICH_VERSION,
    reviewStatus: "unreviewed_draft",
    deutsch,
    islamisch,
    zeilen: haupt.zeilen,
    konflikte: haupt.konflikte,
    ...(intern ? { pruefszenarioInternePruefwerte: intern } : {}),
    schritte: [...deutsch.schritte, ...islamisch.schritte],
  };
}
