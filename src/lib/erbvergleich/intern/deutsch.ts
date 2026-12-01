import "server-only";
import { add, div, frac, isZero, mul, ONE, sub, ZERO, type Fraction } from "@/lib/inheritance/fraction";
import { akVerhindertQuoten } from "./ausschluss";
import { pruefeEingabe } from "./pruefung";
import { pruefeRechenfreigabe } from "./schalter";
import type { Abkoemmling, AkId, DeutschesErgebnis, ErbvergleichInput, Grosselternpaar, Rechenschritt, Vorfahr } from "../types";

/**
 * German statutory succession (orders 1–3 with representation), spouse share by marital property regime and
 * Pflichtteil quotas. Exact fractions only. UNGEPRÜFT – Entwurf zur anwaltlichen Prüfung.
 *
 * Out of scope (returned as nicht_berechenbar or sonderfall, never approximated): order 4+, § 1931 Abs. 1 S. 2,
 * unknown marital property regime, more than one spouse and every exclusion criterion with "keine_quoten" (ausschluss.ts).
 */

export const VATER_ID = "vater";
export const MUTTER_ID = "mutter";

export interface DeutschOptionen {
  /**
   * Compute with the non-increased spouse share (§ 1371 Abs. 2 Hs. 2): used when the spouse in a Zugewinngemeinschaft
   * is neither heir nor legatee. The resulting Pflichtteile are the "kleiner Pflichtteil" of the spouse and the
   * correspondingly higher Pflichtteile of the others (R1-016).
   */
  ohneZugewinnErhoehung?: boolean;
}

export function hatErben(p: Abkoemmling): boolean {
  return p.alive || (p.children ?? []).some(hatErben);
}

type Out = Map<string, Fraction>;

function gutschreiben(out: Out, id: string, share: Fraction) {
  out.set(id, add(out.get(id) ?? ZERO, share));
}

/** Per stirpes (§ 1924 Abs. 2–4): each line with a living member gets an equal part; the living member excludes their own descendants. */
function nachStaemmen(personen: Abkoemmling[], share: Fraction, out: Out) {
  const staemme = personen.filter(hatErben);
  if (staemme.length === 0) throw new Error("nachStaemmen ohne Erben");
  const teil = div(share, frac(staemme.length));
  for (const p of staemme) {
    if (p.alive) gutschreiben(out, p.id, teil);
    else nachStaemmen(p.children ?? [], teil, out);
  }
}

interface Paar {
  a: Vorfahr;
  b: Vorfahr;
  gemeinsam: Abkoemmling[];
  nurA: Abkoemmling[];
  nurB: Abkoemmling[];
}

function paarHatErben(p: Paar): boolean {
  return p.a.alive || p.b.alive || [...p.gemeinsam, ...p.nurA, ...p.nurB].some(hatErben);
}

/**
 * §§ 1925 Abs. 2–3, 1926 Abs. 2–3: each member of the pair takes half; a predeceased member is represented by their
 * descendants (common children and children of that member only); without descendants their half goes to the other
 * member or, if that member is predeceased too, to the other member's descendants.
 */
function nachPaar(p: Paar, share: Fraction, out: Out) {
  const haelfte = div(share, frac(2));
  const seiten: [Vorfahr, Abkoemmling[], Vorfahr, Abkoemmling[]][] = [
    [p.a, [...p.gemeinsam, ...p.nurA], p.b, [...p.gemeinsam, ...p.nurB]],
    [p.b, [...p.gemeinsam, ...p.nurB], p.a, [...p.gemeinsam, ...p.nurA]],
  ];
  for (const [selbst, eigene, anderer, desAnderen] of seiten) {
    if (selbst.alive) gutschreiben(out, selbst.id, haelfte);
    else if (eigene.some(hatErben)) nachStaemmen(eigene, haelfte, out);
    else if (anderer.alive) gutschreiben(out, anderer.id, haelfte);
    else nachStaemmen(desAnderen, haelfte, out);
  }
}

function elternpaar(input: ErbvergleichInput): Paar {
  const g = input.geschwister ?? [];
  return {
    a: input.vater ?? { id: VATER_ID, alive: false },
    b: input.mutter ?? { id: MUTTER_ID, alive: false },
    gemeinsam: g.filter((s) => s.seite === "voll"),
    nurA: g.filter((s) => s.seite === "vaeterlich"),
    nurB: g.filter((s) => s.seite === "muetterlich"),
  };
}

function grosselternPaar(g: Grosselternpaar): Paar {
  return { a: g.grossvater, b: g.grossmutter, gemeinsam: g.gemeinsameAbkoemmlinge, nurA: g.nurGrossvater ?? [], nurB: g.nurGrossmutter ?? [] };
}

function sammleIds(personen: Abkoemmling[], into: Set<string>) {
  for (const p of personen) {
    into.add(p.id);
    sammleIds(p.children ?? [], into);
  }
}

export function abgeleiteteAusschluesse(input: ErbvergleichInput): AkId[] {
  const ak = new Set<AkId>(Object.entries(input.ausschlusskriterien ?? {}).filter(([, ja]) => ja === true).map(([id]) => id as AkId));
  const s: Partial<ErbvergleichInput["sonderumstaende"]> = input.sonderumstaende ?? {};
  if (input.ehegatten.length > 1) ak.add("AK-09");
  if (input.ehegatten.length === 1) {
    if (!input.gueterstand || input.gueterstand === "unbekannt") ak.add("AK-07");
    if (input.gueterstand === "guetergemeinschaft" || input.gueterstand === "wahl_zugewinngemeinschaft") ak.add("AK-08");
  }
  if (s.ungeborenesKind || s.verschollen || s.gleichzeitigerTod) ak.add("AK-25");
  if (s.adoptivStiefPflegekinder || s.liAnOderUngeklaerteAbstammung) ak.add("AK-20");
  return [...ak].sort();
}

export function berechneDeutsch(input: ErbvergleichInput, opts: DeutschOptionen = {}): DeutschesErgebnis {
  pruefeRechenfreigabe(); // NP2-1: central runtime lock
  // NP-3: the partial calculator checks the input itself – no numbers for incomplete or malformed input.
  const pruefung = pruefeEingabe(input);
  if (pruefung.fehler.length || pruefung.fehlend.length) {
    return { status: "nicht_berechenbar", ordnung: 0, anteile: {}, pflichtteile: {}, ausschluesse: [], gruende: [...pruefung.fehler, ...pruefung.fehlend], schritte: [] };
  }
  const ausschluesse = abgeleiteteAusschluesse(input);
  const schritte: Rechenschritt[] = [];
  const gruende: string[] = [];
  const leer = (ordnung: DeutschesErgebnis["ordnung"]): DeutschesErgebnis => ({
    status: "nicht_berechenbar",
    ordnung,
    anteile: {},
    pflichtteile: {},
    ausschluesse,
    gruende,
    schritte,
  });

  if (akVerhindertQuoten(ausschluesse)) {
    gruende.push("Ausschlusskriterium ohne Quotenberechnung: anwaltliche oder notarielle Prüfung nötig.");
    return leer(0);
  }
  // R1-025: Wahl-Zugewinngemeinschaft not reviewed – no numbers (Fable M5).
  if (input.ehegatten.length === 1 && input.gueterstand === "wahl_zugewinngemeinschaft") {
    gruende.push("Wahl-Zugewinngemeinschaft (deutsch-französisch): Ehegattenerbteil nicht geprüft – nicht berechnet (R1-025).");
    return leer(0);
  }
  // R1-078: a homicide may lead to Erbunwürdigkeit (only by challenge); quotas uncertain (Fable N5).
  if (input.sonderumstaende?.toetung) {
    gruende.push("Tötung im Raum: Erbunwürdigkeit möglich (§§ 2339 ff. BGB, R1-078) – nicht berechnet.");
    return leer(0);
  }

  const ehegatte = input.ehegatten.length === 1 ? input.ehegatten[0] : undefined;
  const gs = input.gueterstand;
  const erhoehung = Boolean(ehegatte) && gs === "zugewinngemeinschaft" && !opts.ohneZugewinnErhoehung;
  const out: Out = new Map();

  const o1 = input.kinder.filter(hatErben);
  const eltern = elternpaar(input);
  let ordnung: DeutschesErgebnis["ordnung"];
  let qE: Fraction = ZERO;

  if (o1.length > 0) {
    ordnung = 1;
    schritte.push({ seite: "deutsch", text: `Erste Ordnung: ${o1.length} Stamm/Stämme (lebende Kinder und vorverstorbene Kinder mit Abkömmlingen).`, ruleIds: ["R1-002", "R1-003"], normen: ["§ 1924 BGB", "§ 1930 BGB"] });
    if (ehegatte) {
      if (gs === "guetertrennung" && o1.length <= 2) {
        qE = frac(1, o1.length + 1);
        schritte.push({ seite: "deutsch", text: `Gütertrennung mit ${o1.length} Kind(ern): Ehegatte und jedes Kind zu gleichen Teilen, Ehegatte ${qE.num}/${qE.den}.`, ruleIds: ["R1-020"], normen: ["§ 1931 Abs. 4 BGB"] });
      } else {
        qE = frac(1, 4);
        schritte.push({ seite: "deutsch", text: "Ehegatte neben der ersten Ordnung: 1/4.", ruleIds: ["R1-013"], normen: ["§ 1931 Abs. 1 BGB"] });
      }
    }
  } else if (paarHatErben(eltern)) {
    ordnung = 2;
    schritte.push({ seite: "deutsch", text: "Zweite Ordnung: Eltern zu gleichen Teilen; ein vorverstorbener Elternteil wird durch seine Abkömmlinge (Geschwister, Halbgeschwister) vertreten.", ruleIds: ["R1-002", "R1-006"], normen: ["§ 1925 BGB"] });
    if (ehegatte) {
      qE = frac(1, 2);
      schritte.push({ seite: "deutsch", text: "Ehegatte neben der zweiten Ordnung: 1/2.", ruleIds: ["R1-013"], normen: ["§ 1931 Abs. 1 BGB"] });
    }
  } else {
    const gp = input.grosseltern;
    const lebtGrosselternteil = gp
      ? [gp.vaeterlich.grossvater, gp.vaeterlich.grossmutter, gp.muetterlich.grossvater, gp.muetterlich.grossmutter].some((v) => v.alive)
      : Boolean(input.grosselternLeben);
    if (ehegatte && !lebtGrosselternteil) {
      ordnung = 0;
      qE = ONE;
      schritte.push({ seite: "deutsch", text: "Weder Verwandte der 1. oder 2. Ordnung noch Großeltern: Ehegatte erbt allein.", ruleIds: ["R1-013"], normen: ["§ 1931 Abs. 2 BGB"] });
      const drittOrdnung = gp
        ? [gp.vaeterlich, gp.muetterlich].flatMap((p) => [...p.gemeinsameAbkoemmlinge, ...(p.nurGrossvater ?? []), ...(p.nurGrossmutter ?? [])])
        : [];
      if (drittOrdnung.some(hatErben)) ausschluesse.push("AK-27");
    } else if (!gp) {
      gruende.push(lebtGrosselternteil ? "Großeltern leben: Angaben zur dritten Ordnung (§ 1926 BGB) fehlen." : "Keine Erben der 1. und 2. Ordnung: Angaben zur dritten Ordnung fehlen.");
      return leer(3);
    } else {
      const v = grosselternPaar(gp.vaeterlich);
      const m = grosselternPaar(gp.muetterlich);
      if (!paarHatErben(v) && !paarHatErben(m)) {
        gruende.push("Keine Erben der 1. bis 3. Ordnung: vierte Ordnung oder Erbrecht des Staates (§§ 1928, 1929, 1936 BGB) – nicht berechnet.");
        ausschluesse.push("AK-27");
        return { ...leer(4), ausschluesse: [...new Set(ausschluesse)].sort() as AkId[] };
      }
      ordnung = 3;
      if (!ausschluesse.includes("AK-27")) ausschluesse.push("AK-27");
      schritte.push({ seite: "deutsch", text: "Dritte Ordnung: je Großelternpaar 1/2; vorverstorbene Großelternteile werden durch ihre Abkömmlinge vertreten.", ruleIds: ["R1-002", "R1-007"], normen: ["§ 1926 BGB"] });
      if (ehegatte) qE = frac(1, 2);
      const rest3 = sub(ONE, erhoehung ? add(qE, frac(1, 4)) : qE);
      const probe: Out = new Map();
      const paare = [v, m].filter(paarHatErben);
      for (const p of paare) nachPaar(p, div(rest3, frac(paare.length)), probe);
      const grosselternIds = new Set([v.a.id, v.b.id, m.a.id, m.b.id]);
      if (ehegatte && [...probe.keys()].some((id) => !grosselternIds.has(id))) {
        gruende.push("Großeltern treffen mit Abkömmlingen von Großeltern neben dem Ehegatten zusammen (§ 1931 Abs. 1 S. 2 BGB) – nicht berechnet.");
        return { ...leer(3), ausschluesse: [...new Set(ausschluesse)].sort() as AkId[] };
      }
      if (ehegatte) schritte.push({ seite: "deutsch", text: "Ehegatte neben Großeltern: 1/2.", ruleIds: ["R1-013"], normen: ["§ 1931 Abs. 1 BGB"] });
    }
  }

  if (ehegatte && erhoehung && !isZero(sub(ONE, qE))) {
    qE = add(qE, frac(1, 4));
    schritte.push({ seite: "deutsch", text: "Zugewinngemeinschaft: Erhöhung um 1/4 (erbrechtliche Lösung).", ruleIds: ["R1-014"], normen: ["§ 1371 Abs. 1 BGB"] });
  } else if (ehegatte && gs === "zugewinngemeinschaft" && opts.ohneZugewinnErhoehung) {
    schritte.push({ seite: "deutsch", text: "Ehegatte weder Erbe noch Vermächtnisnehmer: Berechnung mit dem nicht erhöhten Ehegattenerbteil (kleiner Pflichtteil).", ruleIds: ["R1-016"], normen: ["§ 1371 Abs. 2 BGB"] });
  }
  if (ehegatte) gutschreiben(out, ehegatte.id, qE);
  const rest = sub(ONE, qE);

  if (!isZero(rest)) {
    if (ordnung === 1) nachStaemmen(o1, rest, out);
    else if (ordnung === 2) nachPaar(eltern, rest, out);
    else if (ordnung === 3 && input.grosseltern) {
      const paare = [grosselternPaar(input.grosseltern.vaeterlich), grosselternPaar(input.grosseltern.muetterlich)].filter(paarHatErben);
      // § 1926 Abs. 4: if one pair is gone without descendants, the other pair takes everything.
      for (const p of paare) nachPaar(p, div(rest, frac(paare.length)), out);
    }
  }

  const anteile = Object.fromEntries(out);

  // Pflichtteil (§ 2303): descendants, parents and spouse who are statutory heirs; never siblings or grandparents (R1-028, R1-029).
  const berechtigt = new Set<string>();
  sammleIds(input.kinder, berechtigt);
  berechtigt.add(eltern.a.id);
  berechtigt.add(eltern.b.id);
  if (ehegatte) berechtigt.add(ehegatte.id);
  const pflichtteile: Record<string, Fraction> = {};
  for (const [id, q] of out) if (berechtigt.has(id)) pflichtteile[id] = mul(q, frac(1, 2));
  schritte.push({
    seite: "deutsch",
    text: erhoehung
      ? "Pflichtteil = 1/2 des gesetzlichen Erbteils; Ehegatte aus dem erhöhten Erbteil (großer Pflichtteil, nur wenn er Erbe oder Vermächtnisnehmer bleibt)."
      : "Pflichtteil = 1/2 des gesetzlichen Erbteils (Abkömmlinge, Eltern, Ehegatte).",
    ruleIds: erhoehung ? ["R1-028", "R1-019"] : ["R1-028"],
    normen: ["§ 2303 BGB"],
  });

  const finalAk = [...new Set(ausschluesse)].sort() as AkId[];
  if (finalAk.length > 0) gruende.push("Ausschlusskriterium mit Quotenvorbehalt: Zahlen nur zur Prüfung, keine Anzeige.");
  return { status: finalAk.length > 0 ? "sonderfall" : "berechnet", ordnung, anteile, pflichtteile, ausschluesse: finalAk, gruende, schritte };
}
