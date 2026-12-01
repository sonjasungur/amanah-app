"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { debtTypeLabels } from "@/lib/vorsorge/labels";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import type { DebtAmanahItem, DebtStatus, DocumentType } from "@/lib/domain/types";
import { CURRENCIES } from "@/lib/testament/asset-labels";
import { DOCUMENT_CHECKLIST } from "@/lib/vorsorge/documents";
import {
  DEBT_STATUS_LABELS,
  NO_SECRETS_NOTE,
  OBLIGATION_GROUPS,
  OBLIGATION_KINDS,
  PRIORITY_LABELS,
  debtDetail,
  debtTitle,
  estateBlocked, estateTextFindings,
  groupDebts,
  parseAmount,
} from "@/lib/vorsorge/estate";
import { ContactChoice } from "@/components/vorsorge/contact-choice";
import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label, Select } from "@/components/ui/input";

interface Draft {
  type: DebtAmanahItem["type"];
  description: string;
  counterpartyId?: string;
  person: string;
  amount: string;
  currency: string;
  documentType: DocumentType | "";
  locationHint: string;
  status: DebtStatus;
  priority: DebtAmanahItem["priority"];
  note: string;
}

const emptyDraft = (): Draft => ({ type: "debt_owed", description: "", person: "", amount: "", currency: "EUR", documentType: "", locationHint: "", status: "open", priority: "medium", note: "" });

/** Short names for new entries; old entries may be longer and are never cut. */
const TITLE_LIMIT = 120;

/**
 * AP22 EA-16: debts, Amanah and open obligations, structured: kind, short name, counterpart from
 * "Familie & Kontakte", optional amount, document reference, where the papers are, status, priority.
 * Entries can be edited. Texts that look like account numbers, PINs or passwords block saving.
 */
export function DebtsEditor() {
  const uid = useId();
  const { debtsAmanah, familyMembers, updateField } = useAmanahStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const editing = debtsAmanah.find((d) => d.id === editingId);
  const titleLimit = Math.max(TITLE_LIMIT, editing?.description.length ?? 0);

  const findings = estateTextFindings({ description: draft.description, person: draft.person, locationHint: draft.locationHint, note: draft.note });
  const amount = parseAmount(draft.amount);
  const amountInvalid = draft.amount.trim() !== "" && amount === null;
  const blocked = !draft.description.trim() || estateBlocked(findings) || amountInvalid;

  const reset = () => {
    setEditingId(null);
    setDraft(emptyDraft());
  };

  const submit = () => {
    if (blocked) return;
    const entry: DebtAmanahItem = {
      ...(editing ?? {}),
      id: editing?.id ?? crypto.randomUUID(),
      type: draft.type,
      description: draft.description.trim(),
      person: draft.person.trim(),
      priority: draft.priority,
      status: draft.status,
    };
    for (const key of ["counterpartyId", "amount", "currency", "documentType", "locationHint", "note"] as const) delete entry[key];
    if (draft.counterpartyId) entry.counterpartyId = draft.counterpartyId;
    if (amount !== null) {
      entry.amount = amount;
      entry.currency = draft.currency || "EUR";
    }
    if (draft.documentType) entry.documentType = draft.documentType;
    if (draft.locationHint.trim()) entry.locationHint = draft.locationHint.trim();
    if (draft.note.trim()) entry.note = draft.note.trim();
    const current = useAmanahStore.getState().debtsAmanah;
    updateField("debtsAmanah", editing ? current.map((d) => (d.id === editing.id ? entry : d)) : [...current, entry]);
    reset();
  };

  const edit = (d: DebtAmanahItem) => {
    setEditingId(d.id);
    setDraft({
      type: d.type,
      description: d.description,
      counterpartyId: d.counterpartyId,
      person: d.person ?? "",
      amount: typeof d.amount === "number" ? String(d.amount).replace(".", ",") : "",
      currency: d.currency ?? "EUR",
      documentType: d.documentType ?? "",
      locationHint: d.locationHint ?? "",
      status: d.status ?? "open",
      priority: d.priority,
      note: d.note ?? "",
    });
  };

  const remove = (id: string) => {
    updateField("debtsAmanah", useAmanahStore.getState().debtsAmanah.filter((d) => d.id !== id));
    if (editingId === id) reset();
  };

  const err = (field: string) =>
    findings[field] ? (
      <p role="alert" className="text-sm text-danger mt-1" data-testid={`debt-error-${field}`}>
        {findings[field][0].message}
      </p>
    ) : null;

  // Kinds of the first version stay selectable only for entries that already have them.
  const offered = editing && !OBLIGATION_KINDS.includes(editing.type) ? [...OBLIGATION_KINDS, editing.type] : OBLIGATION_KINDS;

  return (
    <div data-testid="debts-editor">
      <Card className="mb-6">
        <CardTitle>{editing ? "Eintrag bearbeiten" : "Neuen Eintrag hinzufügen"}</CardTitle>
        <p className="text-sm text-muted mt-1">{NO_SECRETS_NOTE}</p>
        <p className="text-sm text-muted mt-1">
          Geld, das dir jemand schuldet, trägst du als „Forderung“ in der{" "}
          <Link href="/dashboard/vermoegen" className="underline text-primary">
            Vermögensübersicht
          </Link>{" "}
          ein.
        </p>
        <div className="grid gap-4 mt-4 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${uid}-type`}>Art</Label>
            <Select id={`${uid}-type`} value={draft.type} onChange={(e) => set({ type: e.target.value as DebtAmanahItem["type"] })} data-testid="debt-type">
              {OBLIGATION_GROUPS.map((g) => {
                const kinds = g.kinds.filter((k) => offered.includes(k));
                return kinds.length ? (
                  <optgroup key={g.title} label={g.title}>
                    {kinds.map((k) => (
                      <option key={k} value={k}>{debtTypeLabels[k]}</option>
                    ))}
                  </optgroup>
                ) : null;
              })}
              {editing && !OBLIGATION_GROUPS.some((g) => g.kinds.includes(editing.type)) && (
                <option value={editing.type}>{debtTypeLabels[editing.type] ?? "Unbekannte Art (aus einem Import)"}</option>
              )}
            </Select>
          </div>
          <div>
            <Label htmlFor={`${uid}-desc`}>Kurzbezeichnung</Label>
            <Input id={`${uid}-desc`} value={draft.description} maxLength={titleLimit} onChange={(e) => set({ description: e.target.value })} placeholder="z. B. Privatdarlehen von meinem Bruder" data-testid="debt-description" />
            {err("description")}
          </div>
          <div>
            <ContactChoice
              label="Gegenüber (Person oder Stelle)"
              id={draft.counterpartyId}
              name={draft.person}
              onChange={({ id, name }) => set({ counterpartyId: id, person: name })}
              testId="debt-counterparty"
              typedLabel="Name, Bank oder Stelle"
            />
            {err("person")}
          </div>
          <div>
            <Label htmlFor={`${uid}-amount`}>Betrag (optional)</Label>
            <div className="flex gap-2">
              <Input id={`${uid}-amount`} inputMode="decimal" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="debt-amount" />
              <Select aria-label="Währung" value={draft.currency} onChange={(e) => set({ currency: e.target.value })} className="w-28">
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            {amountInvalid && (
              <p role="alert" className="text-sm text-danger mt-1" data-testid="debt-error-amount">
                Bitte nur einen Betrag eintragen, z. B. 2.500 oder 2500,50.
              </p>
            )}
          </div>
          <div>
            <Label htmlFor={`${uid}-doc`}>Dokument (optional)</Label>
            <Select id={`${uid}-doc`} value={draft.documentType} onChange={(e) => set({ documentType: e.target.value as DocumentType | "" })} data-testid="debt-document">
              <option value="">Kein Dokument</option>
              {DOCUMENT_CHECKLIST.map((d) => (
                <option key={d.type} value={d.type}>{d.title}</option>
              ))}
              <option value="other">Anderes Dokument</option>
            </Select>
          </div>
          <div>
            <Label htmlFor={`${uid}-location`}>Wo liegen die Unterlagen?</Label>
            <Input id={`${uid}-location`} value={draft.locationHint} maxLength={300} onChange={(e) => set({ locationHint: e.target.value })} data-testid="debt-location" />
            {err("locationHint")}
          </div>
          <div>
            <Label htmlFor={`${uid}-status`}>Stand</Label>
            <Select id={`${uid}-status`} value={draft.status} onChange={(e) => set({ status: e.target.value as DebtStatus })} data-testid="debt-status">
              {Object.entries(DEBT_STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor={`${uid}-prio`}>Priorität</Label>
            <Select id={`${uid}-prio`} value={draft.priority} onChange={(e) => set({ priority: e.target.value as DebtAmanahItem["priority"] })}>
              {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor={`${uid}-note`}>Zusätzliche Hinweise (optional)</Label>
            <Textarea id={`${uid}-note`} value={draft.note} onChange={(e) => set({ note: e.target.value })} data-testid="debt-note" />
            {err("note")}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={submit} disabled={blocked} data-testid="debt-save">
            {editing ? "Änderung speichern" : <><Plus size={16} className="mr-2" /> Hinzufügen</>}
          </Button>
          {editing && (
            <Button variant="outline" onClick={reset}>
              Abbrechen
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardTitle>Deine Einträge ({debtsAmanah.length})</CardTitle>
        {debtsAmanah.length === 0 ? (
          <p className="text-sm text-muted mt-4">Noch keine Einträge. Füge Schulden, Amanah und offene Pflichten hinzu.</p>
        ) : (
          <div className="mt-4 space-y-5">
            {groupDebts(debtsAmanah).map((g) => {
              const items = g.items;
              return (
                <section key={g.title} aria-label={g.title}>
                  <h3 className="text-sm font-semibold mb-2">{g.title}</h3>
                  <ul className="space-y-3">
                    {items.map((item) => (
                      <li key={item.id} className="flex items-start justify-between gap-4 rounded-xl border border-primary/10 bg-sand/50 p-4" data-testid="debt-entry">
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="text-xs font-medium bg-primary/10 text-primary px-2 py-0.5 rounded-full">{debtTypeLabels[item.type] ?? "Eintrag"}</span>
                            {item.status && <span className="text-xs px-2 py-0.5 rounded-full bg-muted/10 text-muted">{DEBT_STATUS_LABELS[item.status]}</span>}
                          </div>
                          <p className="text-sm font-medium whitespace-pre-line break-words">{debtTitle(item)}</p>
                          <p className="text-sm text-muted mt-1 break-words">{debtDetail({ familyMembers }, item)}</p>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <Button size="sm" variant="outline" onClick={() => edit(item)} aria-label="Eintrag bearbeiten">
                            <Pencil size={14} aria-hidden />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => remove(item.id)} aria-label="Eintrag löschen" className="text-danger hover:bg-danger/10">
                            <Trash2 size={16} aria-hidden />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
