/**
 * SERVER ONLY (knowledge-client-bundle test): fixed religious rules shown as information in the
 * Janazah forms (recherche/JANAZAH-GHUSL-KAFAN-FRAUEN.md, unreviewed draft). They reach the browser
 * only through /api/vorsorge/regeln and only with the preview switch (owner rule: no unreviewed
 * religious statements in production). The form choices themselves stay usable without them.
 */

/** Fixed rules (JGK-A01, A02, A03, A08, A09) – information only. Unreviewed draft (EA-01.4). */
export const GHUSL_RULES: readonly string[] = [
  "Ein verstorbener Muslim wird gewaschen. Das ist Aufgabe der Gemeinschaft, keine Wahl.",
  "Gewaschen wird grundsätzlich von Personen gleichen Geschlechts. Eine Ehefrau darf ihren Ehemann waschen.",
  "Die Scham bleibt bedeckt (zwischen Nabel und Knien); die Waschung geschieht ruhig und diskret, nur mit den Helfenden.",
  "Den genauen Ablauf bestimmen das Waschteam und seine Rechtsschule.",
];

/** Fixed rules (JGK-B01–B04) – information only. */
export const KAFAN_RULES: readonly string[] = [
  "Das Leichentuch ist Pflicht und wird aus dem Nachlass bezahlt, noch vor Schulden.",
  "Es ist weiß, schlicht und würdig.",
  "Die Zahl der Tücher richtet sich nach der Rechtsschule: bei Männern meist drei, bei Frauen meist fünf.",
];

/** Fixed rules (JGK-C01, C04, C05) – information only. */
export const PRAYER_RULES: readonly string[] = [
  "Für jeden verstorbenen Muslim wird das Totengebet gesprochen. Das ist Aufgabe der Gemeinschaft.",
  "Wie gebetet wird, richtet sich nach der Gemeinde vor Ort.",
  "Eine zügige Bestattung ist empfohlen. Gefragt wird nur, was dir wichtiger ist, wenn abgewogen werden muss.",
];

/** JGK-D01–D03: women may attend the prayer; procession and grave visit are disputed, but no general ban is established. */
export const WOMEN_RULES: readonly string[] = [
  "Frauen dürfen am Totengebet teilnehmen.",
  "Ob Frauen den Leichenzug begleiten und mit zum Grab gehen, beurteilen die Rechtsschulen unterschiedlich. Ein allgemeines Verbot ist nicht belegt.",
  "Es gelten die Regeln der Gemeinde und des Friedhofs vor Ort.",
];

export const RULE_SETS = {
  ghusl: GHUSL_RULES,
  kafan: KAFAN_RULES,
  prayer: PRAYER_RULES,
  women: WOMEN_RULES,
} as const;

export type RuleSetId = keyof typeof RULE_SETS;
