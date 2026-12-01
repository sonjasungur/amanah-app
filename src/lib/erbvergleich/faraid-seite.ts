import { calculateFaraid } from "@/lib/inheritance/calculate";
import { div, frac, type Fraction } from "@/lib/inheritance/fraction";
import type { FaraidCaseInput, HeirKey } from "@/lib/inheritance/types";
import { hatErben, MUTTER_ID, VATER_ID } from "./deutsch";
import type { ErbvergleichInput, FachpruefungHinweis, FaraidSeite, Rechenschritt } from "./types";

/**
 * Farāʾiḍ side of the comparison. Uses the existing calculateFaraid (rule set sunni-nuclear-family) unchanged and only
 * maps persons and blocking reasons to R2 rule IDs. Only cases where the four Sunni schools agree are calculated;
 * every divergence is reported as "fachpruefung_noetig" (R2 §3 column "Unterschied").
 */

/** Maps the persons of the comparison to the counts of FaraidCaseInput; persons of another religion are left out (R2-070, R2-062). */
export function zuFaraidInput(input: ErbvergleichInput, ohneAndersglaeubige: boolean): { fi: FaraidCaseInput; personen: Record<HeirKey, string[]>; ausgeschlossen: string[] } {
  const ausgeschlossen: string[] = [];
  const zaehlt = (p: { id: string; otherReligion?: boolean }) => {
    if (p.otherReligion && ohneAndersglaeubige) {
      ausgeschlossen.push(p.id);
      return false;
    }
    return true;
  };
  const lebendeKinder = input.kinder.filter((k) => k.alive);
  const ehegatten = input.ehegatten.filter(zaehlt);
  const soehne = lebendeKinder.filter((k) => k.sex === "m").filter(zaehlt);
  const toechter = lebendeKinder.filter((k) => k.sex === "f").filter(zaehlt);
  const vater = input.vater?.alive && zaehlt(input.vater) ? input.vater : undefined;
  const mutter = input.mutter?.alive && zaehlt(input.mutter) ? input.mutter : undefined;
  const geschwister = (input.geschwister ?? []).filter((g) => g.alive).filter(zaehlt);
  const s = input.sonderumstaende ?? {};
  const andersglaeubig =
    !ohneAndersglaeubige &&
    [...input.ehegatten, ...input.kinder, ...(input.geschwister ?? []), input.vater, input.mutter].some((p) => p?.otherReligion);

  const male = input.erblasser.sex === "m";
  const fi: FaraidCaseInput = {
    deceasedGender: male ? "male" : "female",
    wives: male ? ehegatten.length : 0,
    husband: !male && ehegatten.length > 0,
    sons: soehne.length,
    daughters: toechter.length,
    father: Boolean(vater),
    mother: Boolean(mutter),
    siblings: geschwister.length,
    grandparents: Boolean(input.grosselternLeben),
    // Children of a predeceased son (sonsChildren); children of a predeceased daughter are ḏawū l-arḥām (R2-065).
    sonsChildren: input.kinder.some((k) => !k.alive && k.sex === "m" && (k.children ?? []).some(hatErben)),
    differentReligionHeirs: andersglaeubig,
    nonBiologicalChildren: Boolean(s.adoptivStiefPflegekinder),
    otherSpecialCircumstances: Boolean(s.ungeborenesKind || s.verschollen || s.gleichzeitigerTod || s.toetung || s.liAnOderUngeklaerteAbstammung),
  };
  return {
    fi,
    personen: {
      husband: !male ? ehegatten.map((e) => e.id) : [],
      wives: male ? ehegatten.map((e) => e.id) : [],
      sons: soehne.map((p) => p.id),
      daughters: toechter.map((p) => p.id),
      father: vater ? [vater.id || VATER_ID] : [],
      mother: mutter ? [mutter.id || MUTTER_ID] : [],
    },
    ausgeschlossen,
  };
}

/** Same conditions as getBlockingReasons, mapped to R2 rule IDs and the school positions of R2 §3. */
export function fachpruefungFuer(fi: FaraidCaseInput, s: ErbvergleichInput["sonderumstaende"] = {}): FachpruefungHinweis[] {
  const h: FachpruefungHinweis[] = [];
  const children = fi.sons + fi.daughters > 0;
  const spouse = fi.deceasedGender === "male" ? fi.wives > 0 : fi.husband;
  if (fi.wives > 1) h.push({ ruleIds: ["R2-087"], schulen: "konsens", grund: "Mehrehe: islamrechtlich teilen die Ehefrauen; Sperre wegen deutschem Recht (AK-09)." });
  if (fi.differentReligionHeirs) h.push({ ruleIds: ["R2-070", "R2-062"], schulen: "konsens", grund: "Religionsverschiedenheit: Erbhindernis nach den vier Schulen; Produktsperre wegen ordre public und § 138 BGB (R2 §4 A7)." });
  if (fi.nonBiologicalChildren) h.push({ ruleIds: ["R2-025"], schulen: "offen", grund: "Adoptiv-, Stief- oder Pflegekinder: kein Erbrecht, Waṣiyya möglich – Schulpositionen nicht belegt." });
  if (s?.ungeborenesKind) h.push({ ruleIds: ["R2-084"], schulen: "ja", grund: "Ungeborenes Kind: Rückbehalt je Schule verschieden." });
  if (s?.verschollen) h.push({ ruleIds: ["R2-085"], schulen: "ja", grund: "Verschollene Person: Fristen je Schule verschieden." });
  if (s?.gleichzeitigerTod) h.push({ ruleIds: ["R2-086"], schulen: "ja", grund: "Gleichzeitiger Tod: Ḥanbalī abweichend." });
  if (s?.toetung) h.push({ ruleIds: ["R2-073"], schulen: "ja", grund: "Tötung als Erbhindernis: Umfang je Schule verschieden." });
  if (s?.liAnOderUngeklaerteAbstammung) h.push({ ruleIds: ["R2-089"], schulen: "ja", grund: "Liʿān oder nichteheliche Abstammung: je Schule verschieden." });
  if (fi.grandparents && (!fi.father || !fi.mother)) h.push({ ruleIds: ["R2-037", "R2-038", "R2-082"], schulen: "ja", grund: "Großeltern erbberechtigt: Großmütter und Großvater mit Geschwistern je Schule verschieden." });
  if (fi.sonsChildren && fi.sons === 0) h.push({ ruleIds: ["R2-034"], schulen: "konsens", grund: "Kinder eines vorverstorbenen Sohnes: Konsensregel, im Rechner nicht umgesetzt." });
  if (fi.siblings > 0 && !(fi.sons > 0 || (fi.father && children))) {
    h.push({ ruleIds: ["R2-036", "R2-039", "R2-040", "R2-041", "R2-053", "R2-062"], schulen: "offen", grund: "Geschwister erben oder mindern die Mutter: Art der Geschwister nicht erfasst, R2-036 je Schule nicht vollständig belegt." });
  }
  if (!children && spouse && fi.father && fi.mother) h.push({ ruleIds: ["R2-080"], schulen: "konsens", grund: "ʿUmariyyatān: Konsens der vier Schulen (Mutter 1/3 des Restes), im Rechner noch nicht umgesetzt." });
  return h;
}

const RADD: FachpruefungHinweis = {
  ruleIds: ["R2-064", "R2-065", "R2-051"],
  schulen: "ja",
  grund: "Rest ohne Resterben: Radd (Ḥanafī/Ḥanbalī) oder Staatskasse (Mālikī/Šāfiʿī klassisch); weitere ʿaṣaba nicht erfasst.",
};

export function berechneFaraidSeite(input: ErbvergleichInput): FaraidSeite {
  const mitReligion = zuFaraidInput(input, false);
  const religionsSperre = mitReligion.fi.differentReligionHeirs;
  // R2-070 is undisputed among the four schools (R2 §3: "nein"), so the comparison may show the shares of the remaining
  // heirs — marked "berechnet_mit_vorbehalt" because the product blocks the case (A7) and German law disagrees (R1-042).
  const { fi, personen, ausgeschlossen } = religionsSperre ? zuFaraidInput(input, true) : mitReligion;
  const fachpruefung = fachpruefungFuer({ ...fi, differentReligionHeirs: religionsSperre }, input.sonderumstaende);
  const r = calculateFaraid(fi);
  const regelwerk = `${r.ruleSet.id}@${r.ruleSet.version}`;
  const base = { awl: false, ausgeschlossenWegenReligion: ausgeschlossen, regelwerk };

  if (r.status === "blocked") {
    const extra = r.reasons.some((x) => x.startsWith("Verbleibender Rest")) ? [RADD] : [];
    const alle = [...fachpruefung, ...extra];
    const divergent = alle.some((x) => x.schulen !== "konsens");
    return { ...base, status: divergent ? "fachpruefung_noetig" : "gesperrt", anteile: {}, fachpruefung: alle, sperrgruende: r.reasons, schritte: [] };
  }

  const anteile: Record<string, Fraction> = {};
  for (const share of r.shares) {
    const ids = personen[share.heir];
    for (const id of ids) anteile[id] = div(share.groupShare, frac(ids.length));
  }
  const schritte: Rechenschritt[] = r.steps.map((st) => ({ seite: "islamisch", text: st.rule, ruleIds: st.ruleIds ?? [] }));
  if (religionsSperre) {
    schritte.unshift({ seite: "islamisch", text: `Religionsverschiedenheit: ${ausgeschlossen.join(", ")} erbt nicht und schließt niemanden aus.`, ruleIds: ["R2-070", "R2-062"] });
  }
  return {
    ...base,
    status: religionsSperre ? "berechnet_mit_vorbehalt" : "berechnet",
    anteile,
    awl: r.awl,
    fachpruefung,
    sperrgruende: [],
    schritte,
  };
}
