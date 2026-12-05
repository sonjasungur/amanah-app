import type { AssetEntry, DocumentType } from "@/lib/domain/types";

/** Document kinds an entry may point to (same list as "Wichtige Dokumente"). */
export const DOCUMENT_TYPES: readonly DocumentType[] = ["patientenverfuegung", "vorsorgevollmacht", "betreuungsverfuegung", "testament", "ausweis", "versicherung", "bank", "grundbuch", "bestattungsvorsorge", "organspende", "other"];

export const ASSET_PRINT_TITLE = "Vermögensübersicht – kein Testament";

/** AP22 EA-16.1: kinds in the order of the overview (assets first, receivables last). */
export const ASSET_TYPES: Record<AssetEntry["type"], string> = {
  bank: "Bankkonto",
  cash: "Bargeld",
  real_estate: "Immobilie",
  investment: "Aktien oder Wertpapiere",
  pension: "Rente oder Pension",
  life_insurance: "Lebensversicherung",
  gold_silver: "Gold, Silber oder Schmuck",
  valuables: "Wertgegenstand",
  vehicle: "Fahrzeug",
  business: "Unternehmen oder Beteiligung",
  receivable: "Forderung (Geld, das mir geschuldet wird)",
  other: "Sonstiges",
};

/** Currencies offered for an optional amount. */
export const CURRENCIES = ["EUR", "TRY", "MAD", "BAM", "CHF", "USD", "GBP", "EGP", "PKR", "DZD", "TND", "ALL"] as const;

const ASSET_TEXT_LIMIT = 2000;

/** For untrusted input: keeps well-formed entries and known fields only. Amounts stay optional. */
export function sanitizeAssets(raw: unknown): AssetEntry[] {
  if (!Array.isArray(raw)) return [];
  const text = (value: unknown, limit = ASSET_TEXT_LIMIT) => (typeof value === "string" && value.trim() ? value.slice(0, limit) : undefined);
  return raw.flatMap((entry): AssetEntry[] => {
    const e = (entry ?? {}) as Partial<Record<keyof AssetEntry, unknown>>;
    const description = text(e.description);
    if (typeof e.id !== "string" || !e.id || !description || typeof e.type !== "string" || !(e.type in ASSET_TYPES)) return [];
    const asset: AssetEntry = { id: e.id.slice(0, 100), type: e.type as AssetEntry["type"], description };
    for (const key of ["approximateValue", "locationHint", "notes"] as const) {
      const value = text(e[key]);
      if (value) asset[key] = value;
    }
    if (typeof e.mortgage === "string" && e.mortgage in MORTGAGE) asset.mortgage = e.mortgage as AssetEntry["mortgage"];
    if (typeof e.ownership === "string" && e.ownership in OWNERSHIP) asset.ownership = e.ownership as AssetEntry["ownership"];
    // AP22 EA-16.1: contact, document reference and an optional amount.
    const contactId = text(e.contactId, 100);
    const contactName = text(e.contactName, 200);
    if (contactId) asset.contactId = contactId;
    if (contactName) asset.contactName = contactName;
    if (typeof e.documentType === "string" && DOCUMENT_TYPES.includes(e.documentType as DocumentType)) asset.documentType = e.documentType as DocumentType;
    if (typeof e.amount === "number" && Number.isFinite(e.amount) && e.amount >= 0 && e.amount < 1e12) asset.amount = Math.round(e.amount * 100) / 100;
    if (typeof e.currency === "string" && (CURRENCIES as readonly string[]).includes(e.currency)) asset.currency = e.currency;
    return [asset];
  });
}

export const MORTGAGE: Record<NonNullable<AssetEntry["mortgage"]>, string> = { ja: "Ja", nein: "Nein", unsicher: "Weiß ich nicht" };
export const OWNERSHIP: Record<NonNullable<AssetEntry["ownership"]>, string> = { allein: "Allein", gemeinsam: "Gemeinsam", unsicher: "Weiß ich nicht" };
