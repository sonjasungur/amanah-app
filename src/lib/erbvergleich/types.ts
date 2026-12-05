import type { Fraction } from "@/lib/inheritance/fraction";

/**
 * R4 Erbvergleich (AP21): German statutory succession compared with farāʾiḍ.
 * Types only. The public entry is erbvergleichFuerNutzer() in ./index.ts; the calculation core lives in ./intern/.
 * UNGEPRÜFT – Entwurf zur anwaltlichen und fachlichen Prüfung. Never shown to users while locked (see schalter.ts).
 * Rule IDs refer to docs/qa/produktion-20261125/ap21-rechtsgrundlagen/R1-regeln.json (R1-xxx, AK-xx) and R2-regeln.json (R2-0xx).
 */

export type Sex = "m" | "f";

/** A descendant (child, grandchild, …) of the deceased or of a parent/grandparent. */
export interface Abkoemmling {
  id: string;
  sex: Sex;
  /** Alive at the time of the succession. A predeceased person is represented by their own descendants. */
  alive: boolean;
  /**
   * Different religion than the (Muslim) deceased. Irrelevant under German law (R1-042), impediment under R2-070.
   * Required for every living person (pruefeEingabe, Fable NP-4); optional in the type only for predeceased persons.
   */
  otherReligion?: boolean;
  children?: Abkoemmling[];
}

export interface Vorfahr {
  id: string;
  alive: boolean;
  otherReligion?: boolean;
}

export type Geschwisterseite = "voll" | "vaeterlich" | "muetterlich";

export interface Geschwister extends Abkoemmling {
  /** voll = same father and mother; vaeterlich/muetterlich = half sibling via that parent. */
  seite: Geschwisterseite;
}

/**
 * A grandparent pair for the third order (§ 1926 BGB). Descendants are split into common children of the pair
 * and children of only one grandparent (half aunts/uncles).
 */
export interface Grosselternpaar {
  grossvater: Vorfahr;
  grossmutter: Vorfahr;
  gemeinsameAbkoemmlinge: Abkoemmling[];
  nurGrossvater?: Abkoemmling[];
  nurGrossmutter?: Abkoemmling[];
}

export type Gueterstand = "zugewinngemeinschaft" | "guetertrennung" | "guetergemeinschaft" | "wahl_zugewinngemeinschaft" | "unbekannt";

export interface Ehegatte {
  id: string;
  /** Required: a spouse of the same sex as the deceased is outside R2-030/R2-031 (Fable N8). */
  sex: Sex;
  otherReligion?: boolean;
}

/** IDs of the exclusion criteria in R1 §10. */
export type AkId =
  | "AK-01" | "AK-02" | "AK-03" | "AK-04" | "AK-05" | "AK-06" | "AK-07" | "AK-08" | "AK-09" | "AK-10"
  | "AK-11" | "AK-12" | "AK-13" | "AK-14" | "AK-15" | "AK-16" | "AK-17" | "AK-18" | "AK-19" | "AK-20"
  | "AK-21" | "AK-22" | "AK-23" | "AK-24" | "AK-25" | "AK-26" | "AK-27" | "AK-28";

export const SONDERUMSTAENDE = [
  "ungeborenesKind",
  "verschollen",
  "gleichzeitigerTod",
  "toetung",
  "liAnOderUngeklaerteAbstammung",
  "adoptivStiefPflegekinder",
] as const;
export type Sonderumstand = (typeof SONDERUMSTAENDE)[number];

/**
 * Every decision-relevant fact must be answered explicitly (Fable H2, same semantics as `missing` in
 * src/lib/testament/faraid-mapping.ts): a missing parent, sibling list, grandparent answer, marital property regime,
 * exclusion criterion or special circumstance never counts as "no" – vergleiche() returns status "fehlend" instead.
 * The optional markers below only exist because the input usually comes from JSON or a form; pruefeEingabe() enforces them.
 */
export interface ErbvergleichInput {
  /** The deceased (Muslim). */
  erblasser: { sex: Sex };
  /** Living spouse(s) at the time of the succession ([] = none). More than one is AK-09 / R2-087. */
  ehegatten: Ehegatte[];
  /** Required when a spouse is entered. */
  gueterstand?: Gueterstand;
  /** All children, living and predeceased ([] = none). A predeceased child needs an explicit `children` list. */
  kinder: Abkoemmling[];
  /** Required: `alive: false` if predeceased. */
  vater: Vorfahr;
  /** Required: `alive: false` if predeceased. */
  mutter: Vorfahr;
  /** Required ([] = none). */
  geschwister: Geschwister[];
  /** Third order (§ 1926). Only needed when neither first nor second order exists; must agree with grosselternLeben. */
  grosseltern?: { vaeterlich: Grosselternpaar; muetterlich: Grosselternpaar };
  /** Required: any grandparent alive. */
  grosselternLeben: boolean;
  /** Required: an explicit yes/no answer for each of AK-01 to AK-28. Criteria derivable from the family data are added automatically. */
  ausschlusskriterien: Record<AkId, boolean>;
  /** Required: an explicit yes/no answer for each special circumstance (R2-073, R2-084 to R2-090). */
  sonderumstaende: Record<Sonderumstand, boolean>;
}

export interface Rechenschritt {
  seite: "deutsch" | "islamisch" | "vergleich";
  text: string;
  /** R1-xxx, R2-0xx or AK-xx. */
  ruleIds: string[];
  normen?: string[];
}

export type DeutscherStatus = "berechnet" | "sonderfall" | "nicht_berechenbar";

export interface DeutschesErgebnis {
  /**
   * berechnet: no exclusion criterion. sonderfall: numbers are exact, but an exclusion criterion applies (display blocked).
   * nicht_berechenbar: no numbers (statute, marital property regime or quotas uncertain).
   */
  status: DeutscherStatus;
  ordnung: 0 | 1 | 2 | 3 | 4;
  /** Statutory share per person id. Empty when nicht_berechenbar. */
  anteile: Record<string, Fraction>;
  /** Pflichtteil quota per entitled person (§ 2303), spouse with the increased share where § 1371 Abs. 1 applies. */
  pflichtteile: Record<string, Fraction>;
  ausschluesse: AkId[];
  gruende: string[];
  schritte: Rechenschritt[];
}

export type FaraidStatus = "berechnet" | "fachpruefung_noetig" | "gesperrt";

export interface FachpruefungHinweis {
  ruleIds: string[];
  /** ja = schools differ (R2 §3), offen = at least one school not evidenced, konsens = agreement but not (yet) implemented or blocked by product decision. */
  schulen: "ja" | "offen" | "konsens";
  grund: string;
}

export interface FaraidSeite {
  status: FaraidStatus;
  /** Share per person id. Empty unless status is "berechnet" (only cases agreed by the four schools). */
  anteile: Record<string, Fraction>;
  awl: boolean;
  /**
   * Internal review values only (never shown to users): shares the rule set would give if the open points in
   * `fachpruefung` were confirmed, e.g. without heirs of another religion (R2-070/R2-062). Empty when not computable.
   */
  internePruefwerte: Record<string, Fraction>;
  /** Persons left out of the farāʾiḍ calculation because of the religion impediment (R2-070). */
  ausgeschlossenWegenReligion: string[];
  fachpruefung: FachpruefungHinweis[];
  sperrgruende: string[];
  schritte: Rechenschritt[];
  regelwerk: string;
}

export type KonfliktCode =
  | "UNTER_PFLICHTTEIL"
  | "ENTERBT_PFLICHTTEIL"
  | "GUETERRECHTLICHE_LOESUNG"
  | "ERBHINDERNIS_RELIGION"
  | "ELTERN_NEBEN_KINDERN"
  | "SOHN_TOCHTER_2_ZU_1"
  | "EHEGATTE_ABWEICHUNG"
  | "ENKEL_REPRAESENTATION"
  | "GESCHWISTER_ABWEICHUNG"
  | "BRUCHTEILE_GEHEN_NICHT_AUF"
  | "UNTER_PFLICHTTEIL_BEI_AUSSCHLAGUNG";

export interface Konflikt {
  code: KonfliktCode;
  personIds: string[];
  text: string;
  ruleIds: string[];
}

/** What a will that copies the farāʾiḍ shares means for a person under German law. */
export type TestamentFolge =
  | { art: "ueber_pflichtteil" }
  | { art: "zusatzpflichtteil"; quote: Fraction }
  | { art: "pflichtteil_enterbt"; quote: Fraction }
  | { art: "gueterrechtliche_loesung"; kleinerPflichtteil: Fraction }
  | { art: "nur_durch_testament" }
  | { art: "kein_pflichtteilsrecht" }
  | { art: "nicht_bewertet" };

export interface VergleichsZeile {
  personId: string;
  rolle: string;
  islamisch: Fraction | null;
  gesetzlich: Fraction | null;
  pflichtteil: Fraction | null;
  beiTestamentNachIslam: TestamentFolge;
  /**
   * INTERNES PRÜFSZENARIO (rechtlich ungeklärt, nur für Kanzlei/Fachperson, nie in einem nutzerfähigen Ergebnis).
   * Set whenever the spouse (Zugewinngemeinschaft) inherits and may therefore disclaim (§ 1371 Abs. 3; Fable M8, NP-2):
   * the result for this person in that variant (Pflichtteile from the non-increased spouse share). Two sub-variants,
   * because the disclaimed share goes to a substitute heir (§ 2096) or accrues to the other heirs (§ 2094) depending on
   * the will (NP-1): ohneAnwachsung = own share unchanged; mitAnwachsung = own share ÷ (1 − spouse share).
   * `beiTestamentNachIslam` only holds "ohne Ausschlagung".
   */
  pruefszenarioAusschlagung?: { ohneAnwachsung: TestamentFolge; mitAnwachsung: TestamentFolge };
}

export interface Bewertung {
  zeilen: VergleichsZeile[];
  konflikte: Konflikt[];
}

export type ErbvergleichErgebnis =
  | Erbvergleich
  | { status: "fehlend"; fehlend: string[] }
  | { status: "eingabefehler"; fehler: string[] };

export interface Erbvergleich {
  status: "ergebnis";
  version: string;
  reviewStatus: "unreviewed_draft";
  deutsch: DeutschesErgebnis;
  islamisch: FaraidSeite;
  zeilen: VergleichsZeile[];
  konflikte: Konflikt[];
  /**
   * INTERNES PRÜFSZENARIO (NP-6): the same evaluation with `islamisch.internePruefwerte` for cases needing review
   * (e.g. Kanzlei case 3). Never part of a user-facing result.
   */
  pruefszenarioInternePruefwerte?: Bewertung;
  schritte: Rechenschritt[];
}
