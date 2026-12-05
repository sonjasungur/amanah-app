"use client";

import { useId } from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import type { BurialCriterion, BurialDecision, BurialPreference, JanazahWishes } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { BUNDESLAENDER, CHECKLIST_INCOMPLETE, REPATRIATION_COUNTRIES, TRANSPORT_LABELS, checklistEntryMark, checklistHeader, checklistMissing, checklistQuery, type ChecklistResult, type ChecklistTarget, type Transport } from "@/lib/burial/checklists";
import { useUnreviewed } from "@/lib/vorsorge/use-unreviewed";
import {
  ALTERNATIVE_KIND_LABELS,
  BURIAL_KIND_LABELS,
  CRITERIA_LABELS,
  CRITERIA_OFFERED,
  FAMILY_GRAVE_LABELS,
  MUSLIM_GRAVEYARD_LABELS,
  NOT_CARRIED_OUT,
  REPATRIATION_NOTE,
  burialChecklistTargets,
  burialConflicts,
  burialDecision,
  clearedBurialValue,
  NOTES_MAX,
  effectiveAlternative,
  isFirstWishConfirmed,
  legacyBurialEntries,
} from "@/lib/vorsorge/burial-decision";
import { CheckboxChoice, RadioChoice } from "@/components/vorsorge/choice-group";
import { LegacyEntries } from "@/components/vorsorge/legacy-entries";
import { GuardedInput, GuardedTextarea } from "@/components/vorsorge/guarded-text";
import { Label, Select } from "@/components/ui/input";
import { ResearchHelp } from "@/components/vorsorge/research-help";

function CountrySelect({ value, other, onChange, testId }: { value?: string; other?: string; onChange: (country: string, other: string) => void; testId: string }) {
  const id = useId();
  return (
    <div className="mt-2 ml-8 grid gap-2 sm:grid-cols-2">
      <div>
        <Label htmlFor={id}>Land</Label>
        <Select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value, other ?? "")} data-testid={testId}>
          <option value="">Noch nicht gewählt</option>
          {Object.entries(REPATRIATION_COUNTRIES).map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </Select>
      </div>
      {value === "other" && (
        <div>
          <Label htmlFor={`${id}-other`}>Welches Land?</Label>
          <GuardedInput id={`${id}-other`} value={other ?? ""} maxLength={100} onSave={(v) => onChange("other", v)} testId={`${testId}-other`} />
        </div>
      )}
    </div>
  );
}

/**
 * EA-13.3: the checklist for one target, never universal; every entry marked unreviewed with source
 * and date. The entries come from the server and only with the preview switch (owner rule: no
 * unreviewed legal content in production); otherwise a neutral pointer stands in their place.
 */
export function BurialChecklist({ label, target }: { label: string; target: ChecklistTarget }) {
  const result = useUnreviewed<ChecklistResult>(`/api/bestattung/checkliste?${checklistQuery(target)}`);
  // RC-N6: a partly released list says so.
  const missing = [...checklistMissing(target), ...(result && result.preview && result.unvollstaendig ? [CHECKLIST_INCOMPLETE] : [])];
  const entries = result && result.preview ? result.entries : [];
  const released = Boolean(result && result.preview && result.freigegeben);
  return (
    <section className="rounded-xl border border-border p-3" data-testid="burial-checklist" aria-label={`Unterlagen – ${label}`}>
      <h4 className="font-semibold text-sm">Unterlagen – {label}</h4>
      {result && !result.preview ? (
        <p className="text-sm mt-1" data-testid="burial-checklist-restricted">
          Die Liste der Unterlagen ist ein Entwurf und erscheint hier nach der rechtlichen Prüfung. Bis dahin sagen Bestatter, Standesamt und Konsulat, welche Unterlagen nötig sind.
        </p>
      ) : (
        <p className="text-xs text-muted mt-1" data-testid="burial-checklist-status">
          {checklistHeader(released)}
        </p>
      )}
      {missing.map((m) => (
        <p key={m} className="text-sm mt-2" data-testid="burial-checklist-missing">{m}</p>
      ))}
      {entries.length > 0 && (
        <ul className="mt-3 space-y-2">
          {entries.map((e) => (
            <li key={e.id} className="rounded-lg bg-sand/40 p-3 text-sm" data-testid="burial-checklist-entry">
              <p className="font-medium">{e.dokument}</p>
              <dl className="mt-1 grid gap-x-3 gap-y-0.5 text-xs sm:grid-cols-[max-content_1fr]">
                <dt className="text-muted">Behörde</dt>
                <dd>{e.behoerde}</dd>
                <dt className="text-muted">Bezugsquelle</dt>
                <dd>{e.bezugsquelle}</dd>
                <dt className="text-muted">Wer</dt>
                <dd>{e.verantwortlich}</dd>
                {e.bedingung && (
                  <>
                    <dt className="text-muted">Gilt nur</dt>
                    <dd>{e.bedingung}</dd>
                  </>
                )}
                <dt className="text-muted">Hinweis</dt>
                <dd>{e.hinweis}</dd>
                <dt className="text-muted">Quelle</dt>
                <dd className="break-all">
                  <a href={e.quelle_link} target="_blank" rel="noreferrer" className="underline text-primary inline-flex items-center gap-1">
                    {e.quelle_link} <ExternalLink size={12} aria-hidden />
                  </a>
                </dd>
                <dt className="text-muted">Stand</dt>
                <dd>
                  {e.stand} · <span data-testid="burial-checklist-unverified">{released ? checklistEntryMark(e, true) : e.verifiziert ? "geprüft" : "ungeprüft"}</span>
                </dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * AP22 EA-13: burial or repatriation as a guided decision with first wish and alternative, the
 * checklists per federal state or destination country, and the old answers kept as "Früher eingetragen".
 * Used by the page "Bestattung" and by the Janazah assistant (one place for the data, D-22).
 */
export function BurialDecisionEditor() {
  const uid = useId();
  const store = useAmanahStore();
  const j = store.janazahWishes;
  const d = burialDecision(store);
  const confirmed = isFirstWishConfirmed(j);
  const conflicts = burialConflicts(store);

  const save = (patch: Partial<BurialDecision>) => {
    const state = useAmanahStore.getState();
    store.updateField("janazahWishes", { ...state.janazahWishes, burial: { ...burialDecision(state), ...patch } });
  };
  const setJanazah = (patch: Partial<Pick<JanazahWishes, "preferredCemetery" | "familyGrave">>) => {
    store.updateField("janazahWishes", { ...useAmanahStore.getState().janazahWishes, ...patch });
  };
  const deleteLegacy = (id: string) => {
    const [section, key] = id.split(".");
    const state = useAmanahStore.getState();
    const value = clearedBurialValue(key);
    if (section === "janazahWishes") store.updateField("janazahWishes", { ...state.janazahWishes, [key]: value } as JanazahWishes);
    if (section === "burialPreference") store.updateField("burialPreference", { ...state.burialPreference, [key]: value } as BurialPreference);
  };
  const legacy = legacyBurialEntries(store).map((e) => ({ id: `${e.section}.${e.key}`, label: e.label, value: e.value }));
  const alt = effectiveAlternative(d);
  // Fable N18: a stored "Muslimisches Grabfeld verfügbar" stays visible and can be unticked; it is no longer offered.
  const criteriaOptions: Partial<Record<BurialCriterion, string>> = d.criteria.includes("muslim_graveyard")
    ? { ...CRITERIA_OFFERED, muslim_graveyard: `${CRITERIA_LABELS.muslim_graveyard} (früher gewählt)` }
    : CRITERIA_OFFERED;
  const repatriationChosen = d.first.kind === "repatriation" || alt.kind === "repatriation";
  const germanyChosen = d.first.kind === "germany" || alt.kind === "germany";
  // Prefilled hint from the region the person already entered (Datenlandkarte §4.3).
  const cemeteryHint = j.locationRegion.trim();

  return (
    <div className="space-y-6" data-testid="burial-decision-editor">
      <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm" role="note" data-testid="burial-not-carried-out">
        {NOT_CARRIED_OUT}
      </p>

      {conflicts.length > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm" role="alert" data-testid="burial-conflict">
          {conflicts.map((c) => (
            <p key={c} className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden /> {c}
            </p>
          ))}
        </div>
      )}
      {!confirmed && d.first.kind && (
        <p className="text-xs text-muted" data-testid="burial-derived-note">
          Die Auswahl wurde aus deinen früheren Antworten abgeleitet. Bitte prüfe sie; gespeichert wird sie, sobald du etwas auswählst.
        </p>
      )}

      <div>
        <RadioChoice
          legend="Wo möchtest du beigesetzt werden? (erster Wunsch)"
          options={BURIAL_KIND_LABELS}
          value={d.first.kind}
          onChange={(kind) => save({ firstConfirmed: kind !== "", first: kind === "repatriation" ? { kind, country: d.first.country, countryOther: d.first.countryOther } : { kind } })}
          testId="burial-first"
        />
        {d.first.kind === "repatriation" && (
          <CountrySelect value={d.first.country} other={d.first.countryOther} onChange={(country, countryOther) => save({ firstConfirmed: true, first: { kind: "repatriation", country, countryOther } })} testId="burial-first-country" />
        )}
      </div>

      {d.first.kind && d.first.kind !== "open" && (
        <div>
          <RadioChoice
            legend="Und wenn das nicht möglich ist? (Alternative)"
            options={ALTERNATIVE_KIND_LABELS}
            value={d.alternative.kind}
            onChange={(kind) => save({ alternative: kind === "repatriation" ? { kind, country: d.alternative.country, countryOther: d.alternative.countryOther } : { kind } })}
            testId="burial-alternative"
          />
          {d.alternative.kind === "repatriation" && (
            <CountrySelect value={d.alternative.country} other={d.alternative.countryOther} onChange={(country, countryOther) => save({ alternative: { kind: "repatriation", country, countryOther } })} testId="burial-alternative-country" />
          )}
        </div>
      )}

      {repatriationChosen && (
        <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm" role="note" data-testid="burial-repatriation-note">
          {REPATRIATION_NOTE}
        </p>
      )}

      {(germanyChosen || repatriationChosen) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${uid}-state`}>Bundesland (Wohnort)</Label>
            <Select id={`${uid}-state`} value={d.bundesland} onChange={(e) => save({ bundesland: e.target.value })} data-testid="burial-bundesland">
              <option value="">Noch nicht gewählt</option>
              {Object.entries(BUNDESLAENDER).map(([code, name]) => (
                <option key={code} value={code}>{name}</option>
              ))}
            </Select>
            <p className="text-xs text-muted mt-1">Bundesland wählen, damit die passenden Unterlagen erscheinen.</p>
          </div>
          {repatriationChosen && (
            <div>
              <Label htmlFor={`${uid}-transport`}>Transport bei einer Überführung</Label>
              <Select id={`${uid}-transport`} value={d.transport} onChange={(e) => save({ transport: e.target.value as Transport | "" })} data-testid="burial-transport">
                <option value="">Noch nicht gewählt</option>
                {Object.entries(TRANSPORT_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </Select>
            </div>
          )}
        </div>
      )}

      <CheckboxChoice legend="Was ist dir bei der Entscheidung wichtig?" options={criteriaOptions as Record<BurialCriterion, string>} value={d.criteria} onChange={(criteria) => save({ criteria })} testId="burial-criteria" />

      <RadioChoice legend="Muslimisches Grabfeld" help={<ResearchHelp helpKey="janazah.muslimGraveyard" label="Muslimisches Grabfeld" />} options={MUSLIM_GRAVEYARD_LABELS} value={d.muslimGraveyard} onChange={(muslimGraveyard) => save({ muslimGraveyard })} testId="burial-graveyard" />

      <div>
        <Label htmlFor={`${uid}-cemetery`}>Gewünschter Friedhof (optional)</Label>
        <GuardedInput id={`${uid}-cemetery`} value={j.preferredCemetery} onSave={(v) => setJanazah({ preferredCemetery: v })} placeholder={cemeteryHint ? `z. B. Friedhof in ${cemeteryHint}` : undefined} testId="burial-cemetery" />
      </div>

      <div>
        <RadioChoice legend="Familiengrab" options={FAMILY_GRAVE_LABELS} value={d.familyGraveStatus} onChange={(familyGraveStatus) => save({ familyGraveStatus })} testId="burial-family-grave" />
        {(d.familyGraveStatus === "exists" || j.familyGrave.trim()) && (
          <div className="mt-2 ml-8">
            <Label htmlFor={`${uid}-grave`}>Wo ist das Familiengrab?</Label>
            <GuardedInput id={`${uid}-grave`} value={j.familyGrave} onSave={(v) => setJanazah({ familyGrave: v })} testId="burial-family-grave-place" />
          </div>
        )}
      </div>

      <div>
        <Label htmlFor={`${uid}-notes`}>Zusätzliche Hinweise</Label>
        <GuardedTextarea id={`${uid}-notes`} value={d.notes} maxLength={NOTES_MAX} onSave={(v) => save({ notes: v })} testId="burial-notes" />
        <p className="text-xs text-muted mt-1">
          {d.notes.length} von {NOTES_MAX} Zeichen
        </p>
      </div>

      <div className="space-y-3" data-testid="burial-checklists">
        <h3 className="font-semibold text-base">Welche Unterlagen gebraucht werden</h3>
        {burialChecklistTargets(d).length === 0 ? (
          <p className="text-sm text-muted" data-testid="burial-checklist-none">
            Eine Liste erscheint, sobald du Deutschland oder ein Zielland gewählt hast. Es gibt keine Liste, die überall gilt.
          </p>
        ) : (
          burialChecklistTargets(d).map(({ label, target }) => <BurialChecklist key={label} label={label} target={target} />)
        )}
      </div>

      <LegacyEntries items={legacy} onDelete={deleteLegacy} testId="burial-legacy" />
    </div>
  );
}
