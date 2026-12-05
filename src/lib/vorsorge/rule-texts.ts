import "server-only";
/**
 * SERVER ONLY (knowledge-client-bundle test): religious statements of the Janazah forms. They reach
 * the browser only through /api/vorsorge/regeln and only with the preview switch (owner rule: no
 * unreviewed religious statements in production). The form choices stay usable without them.
 *
 * Wording after the Opus source check v3 (quellenpruefung/aussagen.csv `korrektur_v3`, KORREKTURLISTE-
 * NACHTRAG-FABLE1.md, -KQ4.md, WIDERSPRUECHE.md W01/W03/W11; v3 replaces earlier wordings, 01.12.2026):
 * - "belegt": reported wording with a listed source (redaktionell; Fable checks the German rendering).
 * - "zurueckgestellt": the source is not sufficient; shown only in the preview and marked there
 *   (coordinator order 01.12.2026; source checks are internal, owner decision).
 * - "ohne-beleg": an organisational sentence without a source and without an entry in the correction
 *   list (unchanged); marked in the preview as well (Fable N26). Every statement states its status.
 */
export type RuleStatus = "belegt" | "zurueckgestellt" | "ohne-beleg";

export interface RuleText {
  /** Id in quellenpruefung/aussagen.csv. */
  id: string;
  text: string;
  status: RuleStatus;
}

const rule = (id: string, text: string, status: RuleStatus): RuleText => ({ id, text, status });

export const GHUSL_RULES: readonly RuleText[] = [
  rule("form:rule-texts:GHUSL_RULES.1", "Der Prophet ﷺ ordnete die Waschung seiner verstorbenen Tochter an (Ṣaḥīḥ al-Buḫārī 1253) und die Waschung eines Mannes, der im Weihezustand gestorben war (Ṣaḥīḥ al-Buḫārī 1265).", "belegt"),
  // v3: status stays "zurueckgestellt" until Fable has checked the new wording.
  rule(
    "form:rule-texts:GHUSL_RULES.2",
    "Nach Ibn Rušd (Bidāyat al-muǧtahid, Bd. 1, S. 240) sind sich die Gelehrten einig, dass Männer Männer und Frauen Frauen waschen. Dass eine Ehefrau ihren verstorbenen Ehemann waschen darf, ist nach Ibn al-Munḏir Konsens (angeführt bei Ibn Qudāma, al-Muġnī, Bd. 2, S. 390; ebenso Ibn Rušd, Bidāya, Bd. 1, S. 241).",
    "zurueckgestellt",
  ),
  rule(
    "form:rule-texts:GHUSL_RULES.3",
    "Nach Ibn Qudāma (al-Muġnī, Bd. 2, S. 338) bleibt bei der Waschung der Bereich zwischen Nabel und Knie bedeckt; eine abweichende Meinung ist ihm dazu nicht bekannt. Empfohlen ist nach ihm, in einem geschützten Raum zu waschen und nur die Helfenden anwesend sein zu lassen (S. 339); wer wäscht oder anwesend ist, soll verbergen, was er sieht, und nicht davon erzählen (S. 340).",
    "belegt",
  ),
  rule("form:rule-texts:GHUSL_RULES.4", "Den genauen Ablauf bestimmen das Waschteam und seine Rechtsschule.", "ohne-beleg"),
];

export const KAFAN_RULES: readonly RuleText[] = [
  // W01: Ibn Qudāma's position, not a general rule. Costs under German law (§ 1968 BGB): law firm, no legal advice here.
  rule(
    "form:rule-texts:KAFAN_RULES.1",
    "Nach Ibn Qudāma (al-Muġnī 2/388, ḥanbalitisch) werden Leichentuch und die notwendigen Kosten von Vorbereitung und Beisetzung aus dem Nachlass vor Schulden, Vermächtnis und Erbe bezahlt.",
    "belegt",
  ),
  rule("form:rule-texts:KAFAN_RULES.2", "Der Prophet ﷺ wurde in drei weiße jemenitische Baumwolltücher gehüllt, ohne Hemd und ohne Turban (Ṣaḥīḥ al-Buḫārī 1264).", "belegt"),
  rule(
    "form:rule-texts:KAFAN_RULES.3",
    "Nach Ibn Rušd (Bidāyat al-muǧtahid, Bd. 1, S. 245) gilt: Nach aš-Šāfiʿī und Aḥmad wird ein Mann in drei, eine Frau in fünf Tücher gehüllt; nach Abū Ḥanīfa sind es bei einer Frau mindestens drei, Sunna fünf, bei einem Mann mindestens zwei, Sunna drei; nach Mālik gibt es keine feste Zahl, ein Tuch genügt, eine ungerade Zahl ist empfohlen.",
    "belegt",
  ),
];

export const PRAYER_RULES: readonly RuleText[] = [
  rule(
    "form:rule-texts:PRAYER_RULES.1",
    "Der Prophet ﷺ betete über Verstorbene (Ṣaḥīḥ al-Buḫārī 1245). Über einen Verstorbenen, der Schulden ohne Deckung hinterließ, betete er zunächst nicht selbst und sagte: ‚Betet über euren Gefährten‘ (Ṣaḥīḥ al-Buḫārī 2289).",
    "belegt",
  ),
  rule("form:rule-texts:PRAYER_RULES.2", "Wie gebetet wird, richtet sich nach der Gemeinde vor Ort.", "ohne-beleg"),
  rule(
    "form:rule-texts:PRAYER_RULES.3",
    "Der Prophet ﷺ sagte: „Beeilt euch mit dem Leichnam (al-ǧanāza): War er rechtschaffen, so ist es Gutes, zu dem ihr ihn bringt; war er es nicht, so ist es ein Übel, das ihr von euren Nacken ablegt.“ (Ṣaḥīḥ al-Buḫārī 1315; Ṣaḥīḥ Muslim 944a). Gefragt wird nur, was dir wichtiger ist, wenn abgewogen werden muss.",
    "belegt",
  ),
];

export const WOMEN_RULES: readonly RuleText[] = [
  // W11: the report, not a general rule.
  rule("form:rule-texts:WOMEN_RULES.1", "Als Saʿd ibn Abī Waqqāṣ starb, ließen die Frauen des Propheten ﷺ seine Bahre in die Moschee bringen und beteten über ihn (Ṣaḥīḥ Muslim 973b).", "belegt"),
  rule(
    "form:rule-texts:WOMEN_RULES.2",
    "Umm ʿAṭiyya berichtet: „Uns (Frauen) wurde untersagt, Leichenzügen zu folgen, doch wurde es uns nicht streng auferlegt.“ (Ṣaḥīḥ al-Buḫārī 1278; Ṣaḥīḥ Muslim 938a). ʿĀʾiša fragte den Propheten ﷺ, wie sie zu den Verstorbenen von al-Baqīʿ sprechen solle, und er lehrte sie den Gruß „Friede sei auf den Bewohnern der Wohnstätten unter den Gläubigen und Muslimen …“ (Ṣaḥīḥ Muslim 974b).",
    "belegt",
  ),
  rule("form:rule-texts:WOMEN_RULES.3", "Es gelten die Regeln der Gemeinde und des Friedhofs vor Ort.", "ohne-beleg"),
];

/** Remarks on single options, added to the neutral labels only with the preview switch. */
export const OPTION_NOTES = {
  washerWife: rule("form:rule-texts:OPTION_NOTES.washerWife", "nach Ibn al-Munḏir Konsens (al-Muġnī, Bd. 2, S. 390)", "belegt"),
  washerHusband: rule(
    "form:rule-texts:OPTION_NOTES.washerHusband",
    "umstritten: nach Ibn Rušd (Bidāya, Bd. 1, S. 241) erlaubt es die Mehrheit, Abū Ḥanīfa nicht; nach Ibn Qudāma (al-Muġnī, Bd. 2, S. 390) ist es die bekannte Lehre Aḥmads (ebenso Mālik, aš-Šāfiʿī), eine zweite Überlieferung von Aḥmad und Abū Ḥanīfa verneinen es",
    "belegt",
  ),
  // v3 (KQ4): OPTION_NOTES.presenceSpouse removed; the option says neutrally "soweit das Waschteam zustimmt".
  scentCamphor: rule("form:rule-texts:OPTION_NOTES.scentCamphor", "wie überliefert (Ṣaḥīḥ al-Buḫārī 1253)", "belegt"),
  notify: rule("form:rule-texts:OPTION_NOTES.notify", "Der Prophet ﷺ gab den Tod an-Naǧāšīs am Tag seines Todes bekannt und betete mit den Leuten über ihn (Ṣaḥīḥ al-Buḫārī 1245).", "belegt"),
  dignity: rule("form:rule-texts:OPTION_NOTES.dignity", "Bedeckung und Verschwiegenheit sind nach Ibn Qudāma (al-Muġnī, Bd. 2, S. 338 und 340) vorgesehen.", "belegt"),
} as const;

/** The prayer place note with its source (preview only); without preview the neutral sentence stands alone. */
export const PRAYER_PLACE_SOURCE = rule(
  "form:janazah-wishes:PRAYER_PLACE_NOTE",
  "Der Prophet ﷺ sagte: „Beeilt euch mit dem Leichnam …“ (Ṣaḥīḥ al-Buḫārī 1315; Ṣaḥīḥ Muslim 944a).",
  "belegt",
);

export const RULE_SETS = {
  ghusl: GHUSL_RULES,
  kafan: KAFAN_RULES,
  prayer: PRAYER_RULES,
  women: WOMEN_RULES,
} as const;

export type RuleSetId = keyof typeof RULE_SETS;
