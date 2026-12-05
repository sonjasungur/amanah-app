"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { BequestWish, YesNoUnsure } from "@/lib/domain/types";
import { BEQUEST_KINDS, bequestFromDraft, bequestToDraft, describeBequestSubject, percentTotal, validateBequestDraft, type BequestDraft } from "@/lib/testament/bequests";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";

const EMPTY_DRAFT: BequestDraft = { kind: "amount", value: "", item: "", beneficiary: "", beneficiaryKind: "person", alsoHeir: "", note: "" };

const ALSO_HEIR: Record<Exclude<YesNoUnsure, "">, string> = { ja: "Ja", nein: "Nein", unsicher: "Weiß ich nicht" };

export const BEQUEST_NON_BINDING = "Unverbindliche Wünsche zur fachlichen Prüfung. Damit wird nichts vermacht, und über die rechtliche Wirksamkeit sagt das nichts aus.";

/** Usage hint on percentages, always shown (AB-3). */
export const BEQUEST_PERCENT_HINT = "Prozentangaben: Worauf sich die Prozente beziehen, klärt die Kanzlei.";

/**
 * The legal statement on percentages (Doku 36, B1, not reviewed) is delivered by the server: released (subject area
 * recht and its own release) or the neutral replacement (src/lib/release/erbrecht-inhalte.json, Owner 02.12.2026).
 */
function PercentNote({ text }: { text: string }) {
  return (
    <div className="text-sm text-muted mt-2">
      <p data-testid="bequest-percent-note">{BEQUEST_PERCENT_HINT}</p>
      <p data-testid="bequest-percent-aussage">{text}</p>
    </div>
  );
}

function PercentTotal({ bequests }: { bequests: BequestWish[] }) {
  if (!bequests.some((b) => b.kind === "percent")) return null;
  const total = percentTotal(bequests);
  return (
    <p className="text-sm text-muted mt-2" data-testid="bequest-percent-total">
      Prozentangaben zusammen: {total.toLocaleString("de-DE")} %
      {total > 100 && " – das ist mehr als 100 %. Bitte prüfe deine Eingaben."}
    </p>
  );
}

function BequestLine({ bequest }: { bequest: BequestWish }) {
  return (
    <>
      <span className="font-medium break-words">{describeBequestSubject(bequest)}</span> für <span className="break-words">{bequest.beneficiary}</span>
      {bequest.beneficiaryKind === "organisation" && " (Einrichtung)"}
      {bequest.alsoHeir && <span className="block text-muted">Auch Erbe: {ALSO_HEIR[bequest.alsoHeir]}</span>}
      {bequest.note && <span className="block text-muted break-words">{bequest.note}</span>}
    </>
  );
}

/** Structured wishes for the conversation. It validates the input and never assesses a wish legally. */
export function BequestEditor({ bequests, onChange, prozentHinweis }: { bequests: BequestWish[]; onChange: (next: BequestWish[]) => void; prozentHinweis: string }) {
  const [draft, setDraft] = useState<BequestDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (patch: Partial<BequestDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const reset = () => {
    setDraft(EMPTY_DRAFT);
    setEditingId(null);
    setErrors([]);
  };

  const submit = () => {
    const found = validateBequestDraft(draft);
    setErrors(found);
    if (found.length) return;
    onChange(
      editingId
        ? bequests.map((b) => (b.id === editingId ? bequestFromDraft(draft, editingId) : b))
        : [...bequests, bequestFromDraft(draft, crypto.randomUUID())],
    );
    reset();
  };

  const edit = (bequest: BequestWish) => {
    setDraft(bequestToDraft(bequest));
    setEditingId(bequest.id);
    setErrors([]);
  };

  const remove = (id: string) => {
    onChange(bequests.filter((x) => x.id !== id));
    if (editingId === id) reset();
  };

  return (
    <div data-testid="bequest-editor">
      <p className="text-sm font-medium mb-3" data-testid="bequest-non-binding">{BEQUEST_NON_BINDING}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="bequest-kind">Was?</Label>
          <Select id="bequest-kind" value={draft.kind} onChange={(e) => set({ kind: e.target.value as BequestWish["kind"] })}>
            {Object.entries(BEQUEST_KINDS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </div>
        {draft.kind === "item" ? (
          <div>
            <Label htmlFor="bequest-item">Gegenstand</Label>
            <Input id="bequest-item" value={draft.item} onChange={(e) => set({ item: e.target.value })} placeholder="z. B. Goldkette" />
          </div>
        ) : (
          <div>
            <Label htmlFor="bequest-value">{draft.kind === "amount" ? "Betrag in Euro" : "Anteil in Prozent"}</Label>
            <Input id="bequest-value" inputMode="decimal" value={draft.value} onChange={(e) => set({ value: e.target.value })} />
          </div>
        )}
        <div>
          <Label htmlFor="bequest-beneficiary">Für wen?</Label>
          <Input id="bequest-beneficiary" value={draft.beneficiary} onChange={(e) => set({ beneficiary: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="bequest-beneficiary-kind">Person oder Einrichtung?</Label>
          <Select id="bequest-beneficiary-kind" value={draft.beneficiaryKind} onChange={(e) => set({ beneficiaryKind: e.target.value as BequestWish["beneficiaryKind"] })}>
            <option value="person">Person</option>
            <option value="organisation">Einrichtung</option>
          </Select>
        </div>
        {draft.beneficiaryKind === "person" && (
          <div>
            <Label htmlFor="bequest-also-heir">Würde die Person auch erben?</Label>
            <Select id="bequest-also-heir" value={draft.alsoHeir} onChange={(e) => set({ alsoHeir: e.target.value as YesNoUnsure })}>
              <option value="">Keine Angabe</option>
              {Object.entries(ALSO_HEIR).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </div>
        )}
        <div className="sm:col-span-2">
          <Label htmlFor="bequest-note">Anmerkung (freiwillig)</Label>
          <Input id="bequest-note" value={draft.note} onChange={(e) => set({ note: e.target.value })} />
        </div>
      </div>
      {errors.length > 0 && (
        <ul className="mt-3 text-sm text-danger" role="alert" data-testid="bequest-errors">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={submit} data-testid="bequest-add">
          {editingId ? "Änderung speichern" : <><Plus size={16} className="mr-2" aria-hidden /> Wunsch hinzufügen</>}
        </Button>
        {editingId && (
          <Button type="button" variant="outline" onClick={reset} data-testid="bequest-edit-cancel">Abbrechen</Button>
        )}
      </div>
      {bequests.length > 0 && (
        <ul className="mt-4 divide-y divide-border" data-testid="bequest-list">
          {bequests.map((b) => (
            <li key={b.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <p className="min-w-0"><BequestLine bequest={b} /></p>
              <div className="flex shrink-0 gap-2">
                <Button type="button" variant="outline" size="sm" aria-label={`Wunsch für ${b.beneficiary} bearbeiten`} onClick={() => edit(b)}>
                  <Pencil size={14} aria-hidden />
                </Button>
                <Button type="button" variant="outline" size="sm" aria-label={`Wunsch für ${b.beneficiary} entfernen`} onClick={() => remove(b.id)}>
                  <Trash2 size={14} aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <PercentTotal bequests={bequests} />
      {(draft.kind === "percent" || bequests.some((b) => b.kind === "percent")) && <PercentNote text={prozentHinweis} />}
    </div>
  );
}

/**
 * The wishes in the conversation paper. The scholar question is religious content: like the shares, it appears only
 * after a recorded scholar review. prozentHinweis and gelehrtenfrage come from the server (src/lib/release/erbrecht-freigabe.ts): the scholar question
 * is null unless the farāʾiḍ rule set and the subject area religion are released.
 */
export function BequestSummary({ bequests, prozentHinweis, gelehrtenfrage }: { bequests: BequestWish[]; prozentHinweis: string; gelehrtenfrage: string | null }) {
  if (bequests.length === 0) return null;
  return (
    <div className="mt-3" data-testid="bequest-summary">
      <p className="text-sm font-medium">Unverbindliche Wünsche zur fachlichen Prüfung (nichts davon ist damit geregelt)</p>
      <ul className="list-disc pl-5 text-sm space-y-1 mt-1">
        {bequests.map((b) => (
          <li key={b.id}><BequestLine bequest={b} /></li>
        ))}
      </ul>
      <PercentTotal bequests={bequests} />
      {bequests.some((b) => b.kind === "percent") && <PercentNote text={prozentHinweis} />}
      {gelehrtenfrage && (percentTotal(bequests) > 100 / 3 || bequests.some((b) => b.alsoHeir === "ja")) && (
        <p className="text-sm text-muted mt-2" data-testid="bequest-scholar-questions">
          {gelehrtenfrage}
        </p>
      )}
    </div>
  );
}
