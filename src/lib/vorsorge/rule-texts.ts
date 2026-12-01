/**
 * SERVER ONLY (knowledge-client-bundle test): religious statements of the Janazah forms. They reach
 * the browser only through /api/vorsorge/regeln and only with the preview switch (owner rule: no
 * unreviewed religious statements in production). The form choices stay usable without them.
 *
 * Wording after the Opus source check (quellenpruefung/KORREKTURLISTE.md, section fast/b, 01.12.2026):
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
  rule("form:rule-texts:GHUSL_RULES.1", "Der Prophet ﷺ ordnete an, Verstorbene zu waschen (Ṣaḥīḥ al-Buḫārī 1253, 1265).", "belegt"),
  rule("form:rule-texts:GHUSL_RULES.2", "Gewaschen wird grundsätzlich von Personen gleichen Geschlechts. Eine Ehefrau darf ihren Ehemann waschen.", "zurueckgestellt"),
  rule("form:rule-texts:GHUSL_RULES.3", "Die Scham bleibt bedeckt (zwischen Nabel und Knien); die Waschung geschieht ruhig und diskret, nur mit den Helfenden.", "zurueckgestellt"),
  rule("form:rule-texts:GHUSL_RULES.4", "Den genauen Ablauf bestimmen das Waschteam und seine Rechtsschule.", "ohne-beleg"),
];

export const KAFAN_RULES: readonly RuleText[] = [
  rule("form:rule-texts:KAFAN_RULES.1", "Das Leichentuch ist Pflicht und wird aus dem Nachlass bezahlt.", "zurueckgestellt"),
  rule("form:rule-texts:KAFAN_RULES.2", "Der Prophet ﷺ wurde in drei weiße jemenitische Baumwolltücher gehüllt, ohne Hemd und ohne Turban (Ṣaḥīḥ al-Buḫārī 1264).", "belegt"),
  rule("form:rule-texts:KAFAN_RULES.3", "Die Zahl der Tücher richtet sich nach der Rechtsschule: bei Männern meist drei, bei Frauen meist fünf.", "zurueckgestellt"),
];

export const PRAYER_RULES: readonly RuleText[] = [
  rule("form:rule-texts:PRAYER_RULES.1", "Der Prophet ﷺ betete über Verstorbene und forderte seine Gefährten dazu auf (Ṣaḥīḥ al-Buḫārī 1245, 2289).", "belegt"),
  rule("form:rule-texts:PRAYER_RULES.2", "Wie gebetet wird, richtet sich nach der Gemeinde vor Ort.", "ohne-beleg"),
  rule("form:rule-texts:PRAYER_RULES.3", "Der Prophet ﷺ sagte: „Beeilt euch mit dem Leichnam …“ (Ṣaḥīḥ al-Buḫārī 1315; Ṣaḥīḥ Muslim 944a). Gefragt wird nur, was dir wichtiger ist, wenn abgewogen werden muss.", "belegt"),
];

export const WOMEN_RULES: readonly RuleText[] = [
  rule("form:rule-texts:WOMEN_RULES.1", "Frauen dürfen am Totengebet teilnehmen: Die Frauen des Propheten ﷺ beteten über Saʿd ibn Abī Waqqāṣ (Ṣaḥīḥ Muslim 973b).", "belegt"),
  rule(
    "form:rule-texts:WOMEN_RULES.2",
    "Umm ʿAṭiyya berichtet: „Uns (Frauen) wurde untersagt, Leichenzügen zu folgen, doch wurde es uns nicht streng auferlegt.“ (Ṣaḥīḥ al-Buḫārī 1278; Ṣaḥīḥ Muslim 938a). Der Prophet ﷺ lehrte ʿĀʾiša, was sie beim Besuch der Gräber sagen soll (Ṣaḥīḥ Muslim 974).",
    "belegt",
  ),
  rule("form:rule-texts:WOMEN_RULES.3", "Es gelten die Regeln der Gemeinde und des Friedhofs vor Ort.", "ohne-beleg"),
];

/** Remarks on single options, added to the neutral labels only with the preview switch. */
export const OPTION_NOTES = {
  washerWife: rule("form:rule-texts:OPTION_NOTES.washerWife", "möglich nach allen Schulen", "zurueckgestellt"),
  washerHusband: rule("form:rule-texts:OPTION_NOTES.washerHusband", "nur soweit nach meiner Rechtsschule zulässig", "zurueckgestellt"),
  presenceSpouse: rule("form:rule-texts:OPTION_NOTES.presenceSpouse", "soweit nach meiner Schule zulässig", "zurueckgestellt"),
  scentCamphor: rule("form:rule-texts:OPTION_NOTES.scentCamphor", "wie überliefert (Ṣaḥīḥ al-Buḫārī 1253)", "belegt"),
  notify: rule("form:rule-texts:OPTION_NOTES.notify", "Der Prophet ﷺ gab den Tod an-Naǧāšīs am Tag seines Todes bekannt und betete mit den Leuten über ihn (Ṣaḥīḥ al-Buḫārī 1245).", "belegt"),
  dignity: rule("form:rule-texts:OPTION_NOTES.dignity", "Bedeckung und Diskretion sind fest vorgesehen.", "zurueckgestellt"),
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
