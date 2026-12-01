import { BLOCKED_MESSAGE, WARN_MESSAGE, assessSecret, printSafe } from "@/lib/validation/secret-guard";
import type { AmanahOrdnerData, AssetEntry, DebtAmanahItem, DebtStatus, DocumentType } from "@/lib/domain/types";
import { ASSET_TYPES, CURRENCIES, DOCUMENT_TYPES } from "@/lib/testament/asset-labels";
import { DOCUMENT_CHECKLIST } from "@/lib/vorsorge/documents";
import { debtTypeLabels } from "@/lib/vorsorge/labels";
import type { LegacyEntry } from "@/lib/vorsorge/ghusl-kafan-wishes";

/**
 * AP22 EA-16 / D-13–D-16: assets, debts, Amanah and open obligations in one central overview.
 *
 * Two stored sections stay separate on purpose (plan-matrix.ts, owner decision: the simple asset
 * overview is free): `assets[]` (free) holds assets and receivables, `debtsAmanah[]` (Plus) holds
 * debts, Amanah and obligations. Nothing is moved between them, so no free account loses data and no
 * Plus data becomes free. Both pages show the other part read only with a link.
 *
 * Other areas (Janazah, Barzakh, Erbprofil, filling assistant) read this place instead of asking
 * again. Their old free texts stay as "Früher eingetragen" until deleted on purpose.
 */

/** Kinds offered for new entries. debt_owed_to_me (→ asset "Forderung") and document (→ "Wichtige Dokumente") stay readable only. */
export const OBLIGATION_KINDS: readonly DebtAmanahItem["type"][] = ["debt_owed", "loan", "borrowed", "entrusted", "zakat", "kaffara", "promise", "forgiveness"];

export const OBLIGATION_GROUPS: readonly { title: string; kinds: readonly DebtAmanahItem["type"][] }[] = [
  { title: "Schulden", kinds: ["debt_owed", "loan"] },
  { title: "Geliehenes und Anvertrautes (Amanah)", kinds: ["borrowed", "entrusted"] },
  { title: "Offene religiöse Verpflichtungen", kinds: ["zakat", "kaffara", "promise", "forgiveness"] },
  { title: "Aus früheren Einträgen", kinds: ["debt_owed_to_me", "document", "hint"] },
];

/** Fable N7: entries of an unknown kind (only from imports) stay visible under "Sonstige Einträge". */
export const OTHER_DEBTS_TITLE = "Sonstige Einträge";

export function groupDebts(debts: readonly DebtAmanahItem[]): { title: string; items: DebtAmanahItem[] }[] {
  const known = OBLIGATION_GROUPS.flatMap((g) => g.kinds);
  const groups = OBLIGATION_GROUPS.map((g) => ({ title: g.title, items: debts.filter((d) => g.kinds.includes(d.type)) }));
  groups.push({ title: OTHER_DEBTS_TITLE, items: debts.filter((d) => !known.includes(d.type)) });
  return groups.filter((g) => g.items.length > 0);
}

export const ASSET_GROUPS: readonly { title: string; kinds: readonly AssetEntry["type"][] }[] = [
  { title: "Konten und Geld", kinds: ["bank", "cash", "investment", "pension", "life_insurance"] },
  { title: "Immobilien und Werte", kinds: ["real_estate", "gold_silver", "valuables", "vehicle", "business"] },
  { title: "Forderungen", kinds: ["receivable"] },
  { title: "Sonstiges", kinds: ["other"] },
];

export const DEBT_STATUS_LABELS: Record<DebtStatus, string> = { open: "Offen", partial: "Teilweise beglichen", settled: "Erledigt" };
export const PRIORITY_LABELS: Record<DebtAmanahItem["priority"], string> = { high: "Hoch", medium: "Mittel", low: "Niedrig" };

export const NO_SECRETS_NOTE = "Trage keine Kontonummern, PINs oder Passwörter ein, auch keine IBAN oder TAN. Nenne nur die Bank oder den Anbieter und wo die Unterlagen liegen.";

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export function documentLabel(type: DocumentType | undefined): string | null {
  if (!type) return null;
  return DOCUMENT_CHECKLIST.find((d) => d.type === type)?.title ?? "Anderes Dokument";
}

export function formatAmount(entry: { amount?: number; currency?: string }): string | null {
  if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount)) return null;
  const currency = entry.currency || "EUR";
  return `${entry.amount.toLocaleString("de-DE", { maximumFractionDigits: 2 })} ${currency}`;
}

/** Parses "1.250,50" or "1250.5"; null for anything that is not a plain amount. */
export function parseAmount(input: string): number | null {
  const t = input.trim().replace(/\s/g, "");
  if (!t) return null;
  const normalized = /,\d{1,2}$/.test(t)
    ? t.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(t)
      ? t.replace(/\./g, "")
      : t.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) && n < 1e12 ? n : null;
}

/**
 * Debts from an old copy or an import: every field of the first version is kept as it is; only the
 * new structured fields are checked, and wrong values of them are dropped.
 */
export function normalizeDebts(raw: unknown): DebtAmanahItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject).map((entry) => {
    const e = { ...entry } as Record<string, unknown>;
    // The editor and the outputs read these as text (Fable N7).
    if (typeof e.description !== "string") e.description = e.description === undefined || e.description === null ? "" : String(e.description);
    if (typeof e.person !== "string") e.person = e.person === undefined || e.person === null ? "" : String(e.person);
    if (e.counterpartyId !== undefined && !(typeof e.counterpartyId === "string" && e.counterpartyId)) delete e.counterpartyId;
    if (e.documentType !== undefined && !DOCUMENT_TYPES.includes(e.documentType as DocumentType)) delete e.documentType;
    if (e.status !== undefined && !(typeof e.status === "string" && e.status in DEBT_STATUS_LABELS)) delete e.status;
    if (e.amount !== undefined && !(typeof e.amount === "number" && Number.isFinite(e.amount) && e.amount >= 0)) delete e.amount;
    if (e.currency !== undefined && !(CURRENCIES as readonly string[]).includes(e.currency as string)) delete e.currency;
    for (const k of ["locationHint", "note"]) if (e[k] !== undefined && typeof e[k] !== "string") delete e[k];
    return e as unknown as DebtAmanahItem;
  });
}

/** Findings for the free texts of an entry, per field. Saving is blocked while there is one. */
export interface EstateFinding {
  level: "warn" | "block";
  message: string;
}

/**
 * Fable N21: the same check as the printout (lib/validation/secret-guard.ts). "block" stops saving;
 * "warn" is saved and shown with the note that it will not be printed.
 */
export function estateTextFindings(fields: Record<string, string | undefined>): Record<string, EstateFinding[]> {
  const result: Record<string, EstateFinding[]> = {};
  for (const [key, value] of Object.entries(fields)) {
    const a = assessSecret(value);
    if (a.level !== "none") result[key] = [{ level: a.level, message: a.level === "block" ? `${a.message} ${BLOCKED_MESSAGE}` : WARN_MESSAGE }];
  }
  return result;
}

export function estateBlocked(findings: Record<string, EstateFinding[]>): boolean {
  return Object.values(findings).some((list) => list.some((f) => f.level === "block"));
}

const safe = (v: string | undefined): string | null => {
  // Fable R2: the stricter print check (also beginnings of secrets).
  return printSafe(text(v));
};

/** Name of the counterpart/contact: the current contact, else the kept text. */
export function counterpartName(data: Pick<AmanahOrdnerData, "familyMembers">, id: string | undefined, fallback: string | undefined): string | null {
  const member = id ? data.familyMembers?.find((m) => m.id === id) : undefined;
  return member?.name.trim() || text(fallback).trim() || null;
}

/** One line of details for a debt entry (outputs and lists). */
export function debtDetail(data: Pick<AmanahOrdnerData, "familyMembers">, d: DebtAmanahItem): string {
  return [
    counterpartName(data, d.counterpartyId, d.person) && `Gegenüber: ${safe(counterpartName(data, d.counterpartyId, d.person) ?? "")}`,
    formatAmount(d) && `Betrag: ${formatAmount(d)}`,
    d.status && `Stand: ${DEBT_STATUS_LABELS[d.status]}`,
    documentLabel(d.documentType) && `Dokument: ${documentLabel(d.documentType)}`,
    safe(d.locationHint) && `Unterlagen: ${safe(d.locationHint)}`,
    `Priorität: ${PRIORITY_LABELS[d.priority] ?? d.priority}`,
    safe(d.note) && `Notiz: ${safe(d.note)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function debtTitle(d: DebtAmanahItem): string {
  return safe(d.description) ?? debtTypeLabels[d.type] ?? "Eintrag";
}

/** Debts, Amanah and obligations that are not settled, in the order of the groups (for Janazah, Barzakh, Erbprofil). */
export function openObligations(data: Pick<AmanahOrdnerData, "debtsAmanah">): DebtAmanahItem[] {
  const order = OBLIGATION_GROUPS.flatMap((g) => g.kinds);
  return [...(data.debtsAmanah ?? [])]
    .filter((d) => d.status !== "settled" && d.type !== "debt_owed_to_me" && d.type !== "document")
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

/** Receivables: new ones in the assets, old ones in the debts list (D-15). */
export function receivables(data: Pick<AmanahOrdnerData, "assets" | "debtsAmanah">): { title: string; from: "assets" | "debtsAmanah" }[] {
  return [
    ...(data.assets ?? []).filter((a) => a.type === "receivable").map((a) => ({ title: a.description, from: "assets" as const })),
    ...(data.debtsAmanah ?? []).filter((d) => d.type === "debt_owed_to_me").map((d) => ({ title: d.description, from: "debtsAmanah" as const })),
  ];
}

export function assetDetail(data: Pick<AmanahOrdnerData, "familyMembers">, a: AssetEntry): string {
  return [
    safe(a.locationHint) && `Unterlagen: ${safe(a.locationHint)}`,
    counterpartName(data, a.contactId, a.contactName) && `Ansprechpartner: ${safe(counterpartName(data, a.contactId, a.contactName) ?? "")}`,
    documentLabel(a.documentType) && `Dokument: ${documentLabel(a.documentType)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function assetCountsByKind(assets: readonly AssetEntry[]): Partial<Record<AssetEntry["type"], number>> {
  const counts: Partial<Record<AssetEntry["type"], number>> = {};
  for (const a of assets) counts[a.type] = (counts[a.type] ?? 0) + 1;
  return counts;
}

export function assetKindLabel(type: AssetEntry["type"]): string {
  return ASSET_TYPES[type] ?? "Sonstiges";
}

const LEGACY_DEBT_TEXTS: readonly { section: "janazahWishes" | "barzakhPlan" | "inheritanceProfile"; key: string; label: string }[] = [
  { section: "janazahWishes", key: "debtsAmanahNotes", label: "Janazah: Hinweise zu Schulden, Amanah oder geliehenen Gegenständen" },
  { section: "janazahWishes", key: "obligationsNotes", label: "Janazah: Hinweise zu offenen Verpflichtungen" },
  { section: "barzakhPlan", key: "importantDebtsAmanah", label: "Barzakh: Wichtige Schulden / Amanah" },
  { section: "inheritanceProfile", key: "debts", label: "Erbprofil: Schulden" },
];

const LEGACY_DONATION_TEXTS: readonly { section: "janazahWishes" | "barzakhPlan" | "inheritanceProfile"; key: string; label: string }[] = [
  { section: "janazahWishes", key: "donationWishes", label: "Janazah: Gewünschte Spenden oder Sadaqa" },
  { section: "barzakhPlan", key: "desiredSadaqaJariya", label: "Barzakh: Gewünschte Sadaqa Jariya" },
  { section: "inheritanceProfile", key: "desiredSadaqaJariya", label: "Erbprofil: Notizen zur Sadaqa Jariya" },
];

type LegacySource = Pick<AmanahOrdnerData, "janazahWishes" | "barzakhPlan" | "inheritanceProfile">;

function legacyTexts(data: LegacySource, list: typeof LEGACY_DEBT_TEXTS, sections?: readonly string[]): LegacyEntry[] {
  return list
    .filter((l) => !sections || sections.includes(l.section))
    .flatMap((l) => {
      const value = text((data[l.section] as unknown as Record<string, unknown>)?.[l.key]).trim();
      return value ? [{ section: l.section as LegacyEntry["section"], key: l.key, label: l.label, value }] : [];
    });
}

/** Old free texts on debts and Amanah (D-14), optionally only those of some areas. */
export function legacyDebtTexts(data: LegacySource, sections?: readonly string[]): LegacyEntry[] {
  return legacyTexts(data, LEGACY_DEBT_TEXTS, sections);
}

/** Old free texts on donations and Sadaqa Jariya (D-16). */
export function legacyDonationTexts(data: LegacySource, sections?: readonly string[]): LegacyEntry[] {
  return legacyTexts(data, LEGACY_DONATION_TEXTS, sections);
}

const POT_LABELS: Record<string, string> = {
  allgemein: "Sadaqa Jariya allgemein",
  wasser: "Wasser & Infrastruktur",
  bildung: "Bildung & Wissen",
  medizin: "Medizinische Sadaqa Jariya",
  gemeinde: "Gemeindeprojekte",
  waisen: "Waisen / Familienhilfe",
};

/** The central donation wishes (page "Sadaqa Jariya" and imported donations[]), as short lines. */
export function donationSummary(data: Pick<AmanahOrdnerData, "sadaqaJariya" | "donations"> & Partial<Pick<AmanahOrdnerData, "familyMembers">>): string[] {
  const s = data.sadaqaJariya;
  const lines: string[] = [];
  if (s) {
    if (s.preferredPot) lines.push(`Bevorzugter Zweck: ${POT_LABELS[s.preferredPot] ?? s.preferredPot}`);
    if (safe(s.monthlyAmount)) lines.push(`Monatlicher Wunschbetrag: ${safe(s.monthlyAmount)}`);
    if (safe(s.oneTimeAmount)) lines.push(`Einmaliger Wunschbetrag: ${safe(s.oneTimeAmount)}`);
    // Fable N15: the current name of the chosen contact, the stored name as fallback.
    const verifier = counterpartName({ familyMembers: data.familyMembers ?? [] }, s.personToVerifyId, s.personToVerify);
    if (safe(verifier ?? "")) lines.push(`Prüfen soll: ${safe(verifier ?? "")}`);
  }
  for (const d of data.donations ?? []) {
    const line = [safe(d.description), safe(d.amount), safe(d.recipient)].filter(Boolean).join(" · ");
    if (line) lines.push(line);
  }
  return lines;
}

/** Rows for outputs of an area that used to ask about debts/donations itself: central data first, old texts after. */
export function centralObligationRows(data: AmanahOrdnerData, sections: readonly string[]): [string, string | null][] {
  const rows: [string, string | null][] = [];
  const open = openObligations(data);
  rows.push(["Offene Schulden und Amanah", open.length ? open.map((d) => `${debtTypeLabels[d.type]}: ${debtTitle(d)}`).join("; ") : null]);
  const donations = donationSummary(data);
  rows.push(["Spendenwünsche (Sadaqa Jariya)", donations.length ? donations.join("; ") : null]);
  for (const l of [...legacyDebtTexts(data, sections), ...legacyDonationTexts(data, sections)]) rows.push([`${l.label} (früher eingetragen)`, safe(l.value)]);
  return rows;
}

/** For the filling assistant (D-14): a note becomes an entry of the central list to be sorted, never a Barzakh text. */
export function debtEntryFromHint(id: string, hint: string): DebtAmanahItem {
  return { id, type: "hint", description: hint.slice(0, 2000), person: "", priority: "medium", status: "open" };
}

/**
 * D-13: the inheritance profile asks "Immobilien? Firma? Auslandseigentum?" itself. Its answers are
 * never changed automatically (§7 R-10); a difference to the asset overview is only pointed out.
 */
export function profileAssetHints(data: Pick<AmanahOrdnerData, "inheritanceProfile" | "assets">): string[] {
  const p = data.inheritanceProfile;
  const counts = assetCountsByKind(data.assets ?? []);
  const hints: string[] = [];
  if (p.realEstate === false && counts.real_estate) hints.push("Im Erbprofil steht „keine Immobilien“, in der Vermögensübersicht ist eine Immobilie eingetragen.");
  if (p.realEstate === null && counts.real_estate) hints.push("In der Vermögensübersicht ist eine Immobilie eingetragen. Beantworte bitte auch die Frage „Immobilien?“.");
  if (p.companyGmbH === false && counts.business) hints.push("Im Erbprofil steht „keine Firma“, in der Vermögensübersicht ist ein Unternehmen oder eine Beteiligung eingetragen.");
  if (p.companyGmbH === null && counts.business) hints.push("In der Vermögensübersicht ist ein Unternehmen oder eine Beteiligung eingetragen. Beantworte bitte auch die Frage „Firma / GmbH?“.");
  return hints;
}
