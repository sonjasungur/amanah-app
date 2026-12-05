"use client";

import { useId, useState } from "react";
import { Pencil, Plus, Printer, Trash2 } from "lucide-react";
import type { AssetEntry, DocumentType } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { ASSET_PRINT_TITLE, ASSET_TYPES, CURRENCIES, MORTGAGE, OWNERSHIP } from "@/lib/testament/asset-labels";
import { DOCUMENT_CHECKLIST } from "@/lib/vorsorge/documents";
import { ASSET_GROUPS, NO_SECRETS_NOTE, assetDetail, estateBlocked, estateTextFindings, formatAmount, parseAmount } from "@/lib/vorsorge/estate";
import { ContactChoice } from "@/components/vorsorge/contact-choice";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";

/** The browser suggests the page title as file name; this one must not read like a will. */
function printInventory() {
  const title = document.title;
  document.title = ASSET_PRINT_TITLE;
  window.print();
  document.title = title;
}

interface Draft {
  type: AssetEntry["type"];
  description: string;
  locationHint: string;
  mortgage: AssetEntry["mortgage"] | "";
  ownership: AssetEntry["ownership"] | "";
  contactId?: string;
  contactName: string;
  documentType: DocumentType | "";
  amount: string;
  currency: string;
}

const emptyDraft = (): Draft => ({ type: "bank", description: "", locationHint: "", mortgage: "", ownership: "", contactName: "", documentType: "", amount: "", currency: "EUR" });

function FieldError({ messages, field }: { messages: Record<string, { message: string }[]>; field: string }) {
  if (!messages[field]) return null;
  return (
    <p role="alert" className="text-sm text-danger mt-1" data-testid={`asset-error-${field}`}>
      {messages[field][0].message}
    </p>
  );
}

/**
 * Where things are, so the family can find them (free, plan matrix "asset_overview"). AP22 EA-16.1:
 * more kinds incl. cash, valuables and receivables, a contact, a document reference and an optional
 * amount. Texts that look like account numbers, PINs or passwords block saving (shared check).
 */
export function AssetOverview() {
  const uid = useId();
  const assets = useAmanahStore((s) => s.assets);
  const members = useAmanahStore((s) => s.familyMembers);
  const updateField = useAmanahStore((s) => s.updateField);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const findings = estateTextFindings({ description: draft.description, locationHint: draft.locationHint, contactName: draft.contactName });
  const amount = parseAmount(draft.amount);
  const amountInvalid = draft.amount.trim() !== "" && amount === null;
  const blocked = !draft.description.trim() || estateBlocked(findings) || amountInvalid;

  const reset = () => {
    setEditingId(null);
    setDraft(emptyDraft());
  };

  const submit = () => {
    if (blocked) return;
    const previous = assets.find((a) => a.id === editingId);
    const entry: AssetEntry = { id: previous?.id ?? crypto.randomUUID(), type: draft.type, description: draft.description.trim(), locationHint: draft.locationHint.trim() || undefined };
    // Older entries may hold these; the form does not show them, so they must not get lost.
    if (previous?.approximateValue) entry.approximateValue = previous.approximateValue;
    if (previous?.notes) entry.notes = previous.notes;
    if (draft.type === "real_estate") {
      if (draft.mortgage) entry.mortgage = draft.mortgage;
      if (draft.ownership) entry.ownership = draft.ownership;
    }
    if (draft.contactId) entry.contactId = draft.contactId;
    if (draft.contactName.trim()) entry.contactName = draft.contactName.trim();
    if (draft.documentType) entry.documentType = draft.documentType;
    if (amount !== null) {
      entry.amount = amount;
      entry.currency = draft.currency || "EUR";
    }
    updateField("assets", previous ? assets.map((a) => (a.id === previous.id ? entry : a)) : [...assets, entry]);
    reset();
  };

  const edit = (entry: AssetEntry) => {
    setEditingId(entry.id);
    setDraft({
      type: entry.type,
      description: entry.description,
      locationHint: entry.locationHint ?? "",
      mortgage: entry.mortgage ?? "",
      ownership: entry.ownership ?? "",
      contactId: entry.contactId,
      contactName: entry.contactName ?? "",
      documentType: entry.documentType ?? "",
      amount: typeof entry.amount === "number" ? String(entry.amount).replace(".", ",") : "",
      currency: entry.currency ?? "EUR",
    });
  };

  const remove = (id: string) => {
    updateField("assets", assets.filter((a) => a.id !== id));
    if (editingId === id) reset();
  };

  return (
    <Card className="mt-6" data-testid="asset-overview">
      <CardTitle>Vermögensübersicht</CardTitle>
      <p className="mt-1 text-sm text-muted">Damit deine Familie weiß, was es gibt und wo die Unterlagen liegen. Beträge sind nicht nötig. Das ist keine Bewertung und ersetzt kein Testament.</p>
      <p className="mt-1 text-sm text-muted">{NO_SECRETS_NOTE}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="asset-type">Art</Label>
          <Select id="asset-type" value={draft.type} onChange={(e) => set({ type: e.target.value as AssetEntry["type"] })}>
            {ASSET_GROUPS.map((g) => (
              <optgroup key={g.title} label={g.title}>
                {g.kinds.map((k) => (
                  <option key={k} value={k}>{ASSET_TYPES[k]}</option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="asset-description">{draft.type === "real_estate" ? "Adresse oder Bezeichnung" : draft.type === "receivable" ? "Wer schuldet dir was?" : "Bezeichnung"}</Label>
          <Input id="asset-description" maxLength={300} value={draft.description} onChange={(e) => set({ description: e.target.value })} placeholder={draft.type === "bank" ? "z. B. Girokonto bei der Sparkasse" : undefined} />
          <FieldError messages={findings} field="description" />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="asset-location">Wo liegen die Unterlagen?</Label>
          <Input id="asset-location" maxLength={300} value={draft.locationHint} onChange={(e) => set({ locationHint: e.target.value })} placeholder="z. B. Ordner im Arbeitszimmer" />
          <FieldError messages={findings} field="locationHint" />
        </div>
        <div>
          <ContactChoice
            label="Ansprechperson oder Stelle (optional)"
            id={draft.contactId}
            name={draft.contactName}
            onChange={({ id, name }) => set({ contactId: id, contactName: name })}
            testId="asset-contact"
            typedLabel="z. B. Bank, Berater, Mieter"
          />
          <FieldError messages={findings} field="contactName" />
        </div>
        <div>
          <Label htmlFor={`${uid}-doc`}>Dokument (optional)</Label>
          <Select id={`${uid}-doc`} value={draft.documentType} onChange={(e) => set({ documentType: e.target.value as DocumentType | "" })} data-testid="asset-document">
            <option value="">Kein Dokument</option>
            {DOCUMENT_CHECKLIST.map((d) => (
              <option key={d.type} value={d.type}>{d.title}</option>
            ))}
            <option value="other">Anderes Dokument</option>
          </Select>
        </div>
        <div>
          <Label htmlFor={`${uid}-amount`}>Betrag (optional, ungefähr)</Label>
          <div className="flex gap-2">
            <Input id={`${uid}-amount`} inputMode="decimal" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="asset-amount" />
            <Select aria-label="Währung" value={draft.currency} onChange={(e) => set({ currency: e.target.value })} className="w-28">
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </div>
          {amountInvalid && (
            <p role="alert" className="text-sm text-danger mt-1" data-testid="asset-error-amount">
              Bitte nur einen Betrag eintragen, z. B. 2.500 oder 2500,50.
            </p>
          )}
          <p className="text-xs text-muted mt-1">Wird nicht gedruckt.</p>
        </div>
        {draft.type === "real_estate" && (
          <>
            <div>
              <Label htmlFor="asset-mortgage">Hypothek oder Kredit?</Label>
              <Select id="asset-mortgage" value={draft.mortgage} onChange={(e) => set({ mortgage: e.target.value as AssetEntry["mortgage"] | "" })}>
                {Object.entries({ "": "Keine Angabe", ...MORTGAGE }).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="asset-ownership">Eigentum</Label>
              <Select id="asset-ownership" value={draft.ownership} onChange={(e) => set({ ownership: e.target.value as AssetEntry["ownership"] | "" })}>
                {Object.entries({ "": "Keine Angabe", ...OWNERSHIP }).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
          </>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" onClick={submit} disabled={blocked} data-testid="asset-add">
          {editingId ? "Änderung speichern" : <><Plus size={16} className="mr-2" aria-hidden /> Hinzufügen</>}
        </Button>
        {editingId && (
          <Button type="button" variant="outline" onClick={reset} data-testid="asset-edit-cancel">Abbrechen</Button>
        )}
      </div>
      {assets.length > 0 && (
        <ul className="mt-4 divide-y divide-border" data-testid="asset-list">
          {assets.map((a) => {
            const detail = assetDetail({ familyMembers: members }, a);
            return (
              <li key={a.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{ASSET_TYPES[a.type] ?? "Sonstiges"}: {a.description}</p>
                  {detail && <p className="text-muted break-words">{detail}</p>}
                  {formatAmount(a) && <p className="text-muted">Betrag: {formatAmount(a)}</p>}
                  {a.mortgage && <p className="text-muted">Hypothek oder Kredit: {MORTGAGE[a.mortgage]}</p>}
                  {a.ownership && <p className="text-muted">Eigentum: {OWNERSHIP[a.ownership]}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button type="button" variant="outline" size="sm" aria-label={`${a.description} bearbeiten`} onClick={() => edit(a)}>
                    <Pencil size={14} aria-hidden />
                  </Button>
                  <Button type="button" variant="outline" size="sm" aria-label={`${a.description} entfernen`} onClick={() => remove(a.id)}>
                    <Trash2 size={14} aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {assets.length > 0 && (
        <Button type="button" variant="outline" className="mt-3" onClick={printInventory} data-testid="asset-print">
          <Printer size={16} className="mr-2" aria-hidden /> Als PDF speichern oder drucken
        </Button>
      )}
    </Card>
  );
}
