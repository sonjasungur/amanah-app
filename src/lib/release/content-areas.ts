import type { Fachgebiet } from "./release-list";

/**
 * Fable Strang C H3/M6: which subject areas a text touches, by keyword. Used to derive and to cross-check the
 * subject-area marks of the release list (a mark may be broader, never narrower) and the per-part tags of the help box.
 * Word boundaries keep "Sonde" out of "besondere" and "Register" out of "registrieren".
 */
export const MEDICAL_TERMS =
  /\b(Behandlung\w*|Hirntod\w*|Hirnfunktion\w*|Geräte?n?|Beatmung\w*|Reanimation|Wiederbelebung|künstliche[nr]? Ernährung|Magensonde|PEG-Sonde|Sonde|Infusion\w*|Sedierung|palliativ\w*|Palliativ\w*|Morphin|Organspende\w*|Transplantation|Ärztin|Ärzte|Arzt\w*|ärztlich\w*|Intensivstation|Dialyse|Leitlinie\w*|Bundesärztekammer|Wachkoma|Schmerzbehandlung|lebenserhaltend\w*|Medikament\w*)\b/i;
export const LEGAL_TERMS =
  /§|\b(BGB|TPG|PStG|PStV|BestG\w*|BestattG\w*|EuErbVO|Pflichtteil\w*|Erbschein\w*|Testierfreiheit|Vollmacht\w*|Vorsorgevollmacht|Betreuungsverfügung|Patientenverfügung\w*|gesetzliche[nr]? Erbfolge|Nachlassgericht\w*|Notar\w*|Standesamt|Bestattungsgesetz\w*|Bestattungsrecht\w*|Landesrecht|deutschen? Recht\w*|Rechtsprechung|Zugewinn\w*|Erbengemeinschaft|Ausschlagung\w*|Totenfürsorge\w*)\b/i;

export function detectAreas(text: string): Fachgebiet[] {
  const out: Fachgebiet[] = [];
  if (MEDICAL_TERMS.test(text)) out.push("medizin");
  if (LEGAL_TERMS.test(text)) out.push("recht");
  return out;
}
