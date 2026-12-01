import { SECRET_WITHHELD, isSecretLike } from "@/lib/validation/secret-like";
import type {
  AmanahOrdnerData,
  JanazahDelayPriority,
  JanazahNotifyGroup,
  JanazahNotifyWay,
  JanazahPrayerWish,
  JanazahStructuredWishes,
  JanazahWishes,
  MadhhabChoice,
  WomenParticipation,
} from "@/lib/domain/types";
import { normalizePersonRefs, personRefNames } from "@/lib/vorsorge/person-refs";
import type { LegacyEntry } from "@/lib/vorsorge/ghusl-kafan-wishes";

/**
 * AP22 EA-11/12/14: Janazah prayer, notification, the women of the family and the legal school.
 * Fixed rules are shown as information, only real room for wishes is asked (recherche
 * JANAZAH-GHUSL-KAFAN-FRAUEN.md §5.1–5.4, unreviewed draft). Disputed views are never shown as a ban.
 * Old free texts stay in their fields and are shown and printed as "früher eingetragen".
 */

/** EA-12.1: always shown below the prayer wishes. */
export const PRAYER_PLACE_NOTE = "Ort und Umstände können abweichen; eine zügige Bestattung hat Vorrang.";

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

export const ISLAMIC_BURIAL_CONFIRMATION = "Ich bin Muslim/Muslima und wünsche eine Bestattung nach islamischen Regeln.";

export const DELAY_LABELS: Record<JanazahDelayPriority, string> = {
  fast: "So zügig wie rechtlich möglich – auch wenn nicht alle Angehörigen anreisen können",
  short_wait: "Kurz warten, damit nahe Angehörige und viele Betende teilnehmen können – nur wenn Imam und Bestatter zustimmen",
  family_imam: "Das sollen Familie und Imam vor Ort entscheiden",
};

export const SCHOOL_LABELS: Record<MadhhabChoice, string> = {
  hanafi: "Ḥanafī",
  maliki: "Mālikī",
  shafii: "Šāfiʿī",
  hanbali: "Ḥanbalī",
  community: "Keine Festlegung – nach der Praxis meiner Gemeinde",
  unknown: "Weiß ich nicht",
};

export const PRAYER_WISH_LABELS: Record<JanazahPrayerWish, string> = {
  inform_community: "Bitte die Gemeinde informieren, damit möglichst viele mitbeten",
  ask_dua: "Bitte meine Familie und Freunde um Duʿāʾ für mich bitten",
  leader: "Das Gebet soll, falls möglich, eine bestimmte Person leiten",
  absentee_abroad: "Angehörige im Ausland: Bittgebet für mich; Totengebet in Abwesenheit, soweit ihre Rechtsschule es vorsieht",
  none: "Keine besonderen Wünsche",
};

export const NOTIFY_WAY_LABELS: Record<JanazahNotifyWay, string> = {
  personal: "Persönlich informieren (Anruf oder Nachricht)",
  via_mosque: "Über die Gemeinde oder Moschee bekannt geben",
  inner_circle: "Nur der engste Kreis",
};

export const NOTIFY_GROUP_LABELS: Record<JanazahNotifyGroup, string> = {
  family: "Gesamte Familie",
  mosque_community: "Moscheegemeinde",
  friends: "Freundeskreis",
  colleagues: "Arbeitgeber und Kollegen",
  neighbours: "Nachbarn",
};

export const WOMEN_LABELS: Record<WomenParticipation, string> = {
  welcome_prayer_and_grave: "Sie sind beim Totengebet und am Grab ausdrücklich willkommen – im Rahmen der Regeln von Gemeinde und Friedhof",
  welcome_prayer_self_decide: "Sie sind beim Totengebet willkommen; ob sie zum Grab mitgehen, entscheiden sie selbst",
  family_decides: "Das überlasse ich meiner Familie und der Gemeinde",
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | "" => (allowed.includes(v as T) ? (v as T) : "");
const pickMany = <T extends string>(v: unknown, allowed: readonly T[]): T[] => (Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : []);
const keys = <T extends string>(r: Record<T, string>) => Object.keys(r) as T[];

export function emptyJanazahStructured(): JanazahStructuredWishes {
  return {
    version: 1,
    delayPriority: "",
    school: "",
    prayerWishes: [],
    prayerLeader: "",
    notifyPeople: [],
    notifyGroups: [],
    notifyWays: [],
    includePeople: [],
    womenParticipation: "",
  };
}

export function normalizeJanazahStructured(raw: unknown): JanazahStructuredWishes | undefined {
  if (!isObject(raw)) return undefined;
  let prayerWishes = pickMany(raw.prayerWishes, keys(PRAYER_WISH_LABELS));
  // "Keine besonderen Wünsche" excludes the others.
  if (prayerWishes.includes("none")) prayerWishes = ["none"];
  return {
    version: 1,
    delayPriority: pick(raw.delayPriority, keys(DELAY_LABELS)),
    school: pick(raw.school, keys(SCHOOL_LABELS)),
    prayerWishes,
    prayerLeader: text(raw.prayerLeader).slice(0, 200),
    notifyPeople: normalizePersonRefs(raw.notifyPeople),
    notifyGroups: pickMany(raw.notifyGroups, keys(NOTIFY_GROUP_LABELS)),
    notifyWays: pickMany(raw.notifyWays, keys(NOTIFY_WAY_LABELS)),
    includePeople: normalizePersonRefs(raw.includePeople),
    womenParticipation: pick(raw.womenParticipation, keys(WOMEN_LABELS)),
  };
}

/** Folder normalisation: every old field stays as it is; structured parts are cleaned if present. */
export function normalizeJanazahWishes(j: JanazahWishes): JanazahWishes {
  const wishes = normalizeJanazahStructured(j.wishes);
  const { wishes: _drop, ...rest } = j;
  void _drop;
  return wishes ? { ...rest, wishes } : rest;
}

/** The structured wishes, or an empty form. Old texts are not interpreted (they stay visible). */
export function janazahStructured(j: JanazahWishes): JanazahStructuredWishes {
  return normalizeJanazahStructured(j.wishes) ?? emptyJanazahStructured();
}

const yesNo = (v: boolean | null | undefined): string => (v === true ? "Ja" : v === false ? "Nein" : "");

/** Old answers on prayer and notification that still hold something (D-08, EA-12). */
export function legacyJanazahEntries(j: JanazahWishes): LegacyEntry[] {
  const entries: { key: keyof JanazahWishes; label: string; value: string }[] = [
    { key: "noUnnecessaryDelay", label: "Keine unnötige Verzögerung?", value: yesNo(j.noUnnecessaryDelay) },
    { key: "janazahPrayer", label: "Wünsche zum Janazah-Gebet", value: text(j.janazahPrayer).trim() },
    { key: "peopleToNotify", label: "Personen, die informiert werden sollen", value: text(j.peopleToNotify).trim() },
    { key: "peopleToInclude", label: "Personen, die ausdrücklich einbezogen werden sollen", value: text(j.peopleToInclude).trim() },
  ];
  return entries.filter((e) => e.value).map((e) => ({ section: "janazahWishes" as const, key: e.key, label: e.label, value: e.value }));
}

/** The value a deleted old entry gets: booleans go back to "not answered". */
export function clearedLegacyValue(key: string): string | null {
  return key === "noUnnecessaryDelay" ? null : "";
}

const safe = (v: string): string | null => (v.trim() ? (isSecretLike(v) ? SECRET_WITHHELD : v.trim()) : null);
const list = (items: string[]): string | null => (items.length ? items.join("; ") : null);

/** Notification: people from contacts, groups and how (D-08). */
export function janazahNotifyRows(data: Pick<AmanahOrdnerData, "janazahWishes" | "familyMembers">): [string, string | null][] {
  const w = janazahStructured(data.janazahWishes);
  const members = data.familyMembers ?? [];
  return [
    ["Bitte informieren", list(personRefNames(w.notifyPeople, members))],
    ["Gruppen", list(w.notifyGroups.map((g) => NOTIFY_GROUP_LABELS[g]))],
    ["Wie informieren", list(w.notifyWays.map((v) => NOTIFY_WAY_LABELS[v]))],
  ];
}

/** Prayer, priority, school and the women of the family. */
export function janazahPrayerRows(data: Pick<AmanahOrdnerData, "janazahWishes" | "familyMembers">): [string, string | null][] {
  const j = data.janazahWishes;
  const w = janazahStructured(j);
  const members = data.familyMembers ?? [];
  const prayer = w.prayerWishes.map((p) => (p === "leader" && w.prayerLeader.trim() ? `${PRAYER_WISH_LABELS[p]}: ${safe(w.prayerLeader)}` : PRAYER_WISH_LABELS[p]));
  return [
    ["Bestattung nach islamischen Regeln", j.islamicBurialDesired === true ? "Ja, ausdrücklich gewünscht" : j.islamicBurialDesired === false ? "Nein" : null],
    ["Wenn abgewogen werden muss", w.delayPriority ? DELAY_LABELS[w.delayPriority] : null],
    ["Rechtsschule für Waschung, Leichentuch und Gebet", w.school ? SCHOOL_LABELS[w.school] : null],
    ["Wünsche zum Totengebet", list(prayer)],
    ["Moschee oder Gemeinde", safe(text(j.preferredMosque))],
    ["Ausdrücklich einbeziehen", list(personRefNames(w.includePeople, members))],
    ["Teilnahme der Frauen der Familie", w.womenParticipation ? WOMEN_LABELS[w.womenParticipation] : null],
  ];
}

/** Old prayer and notification answers for outputs, as "früher eingetragen". */
export function janazahLegacyRows(j: JanazahWishes): [string, string | null][] {
  return legacyJanazahEntries(j).map((e) => [`${e.label} (früher eingetragen)`, safe(e.value)]);
}
