"use client";

import { useId } from "react";
import type { GhuslKafanStructured, GhuslKafanWishes } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import {
  FAMILY_FAREWELL_LABEL,
  GHUSL_PRESENCE_LABELS,
  GHUSL_WASHER_LABELS,
  KAFAN_CLOTH_LABELS,
  KAFAN_SCENT_LABELS,
  ghuslKafanStructured,
  clearLegacyGhuslText,
  legacyGhuslKafanEntries,
} from "@/lib/vorsorge/ghusl-kafan-wishes";
import { ResearchHelp } from "@/components/vorsorge/research-help";
import { HelpTip } from "@/components/ui/help-tip";
import { CheckboxChoice, RadioChoice } from "@/components/vorsorge/choice-group";
import { LegacyEntries } from "@/components/vorsorge/legacy-entries";
import { PersonMultiSelect } from "@/components/vorsorge/person-multi-select";
import { RuleInfo, useOptionNotes, withNote } from "@/components/vorsorge/rule-info";
import { GuardedInput, GuardedTextarea } from "@/components/vorsorge/guarded-text";
import { Label, Select } from "@/components/ui/input";

/**
 * AP22 EA-11.2: Ghusl and Kafan. Used by the page "Ghusl & Kafan" and by the Janazah assistant, so
 * both edit the same data (D-20, D-21). Fixed rules as information; choices only where there is room.
 * Field help: hilfetexte-janazah.json keys janazah.preferredGhuslPersons, ghuslKafan.whoMayBePresent,
 * ghuslKafan.dignityBoundaries, janazah.kafan, ghuslKafan.familyFarewell (registry: Strang C).
 */
export function GhuslKafanEditor() {
  const uid = useId();
  const store = useAmanahStore();
  const g = store.ghuslKafan;
  const w = ghuslKafanStructured(g);
  const notes = useOptionNotes();
  const washerLabels = withNote(withNote(GHUSL_WASHER_LABELS, "wife", notes.washerWife, true), "husband", notes.washerHusband, true);
  const presenceLabels = withNote(GHUSL_PRESENCE_LABELS, "spouse", notes.presenceSpouse);
  const scentLabels = withNote(KAFAN_SCENT_LABELS, "camphor", notes.scentCamphor, true);

  const save = (patch: Partial<GhuslKafanStructured>) => {
    const current = useAmanahStore.getState().ghuslKafan;
    store.updateField("ghuslKafan", { ...current, wishes: { ...ghuslKafanStructured(current), ...patch } });
  };
  const setField = (patch: Partial<Omit<GhuslKafanWishes, "wishes">>) => {
    store.updateField("ghuslKafan", { ...useAmanahStore.getState().ghuslKafan, ...patch });
  };

  const legacy = legacyGhuslKafanEntries(store).map((e) => ({ id: `${e.section}.${e.key}`, label: e.label, value: e.value }));
  const deleteLegacy = (id: string) => {
    const entry = legacyGhuslKafanEntries(useAmanahStore.getState()).find((e) => `${e.section}.${e.key}` === id);
    if (entry) store.updateSections(clearLegacyGhuslText(useAmanahStore.getState(), entry.value));
  };

  return (
    <div className="space-y-6" data-testid="ghusl-kafan-editor">
      <section className="space-y-4" aria-labelledby={`${uid}-ghusl`}>
        <h3 id={`${uid}-ghusl`} className="font-semibold text-base flex flex-wrap items-center">
          Waschung (Ghusl)
          <HelpTip topic="ghusl-personen" />
        </h3>
        <RuleInfo title="Was feststeht" set="ghusl" testId="ghusl-rules" />
        <div>
          <RadioChoice
            legend="Wer soll die Waschung übernehmen?"
            help={<ResearchHelp helpKey="janazah.preferredGhuslPersons" fallback="ghusl-waschung" label="Wer soll die Waschung übernehmen?" />}
            options={washerLabels}
            value={w.washer}
            onChange={(washer) => save({ washer })}
            testId="ghusl-washer"
          />
          {w.washer === "same_gender_person" && (
            <div className="mt-3 ml-8">
              <PersonMultiSelect legend="Welche Person(en)?" value={w.washerPeople} onChange={(washerPeople) => save({ washerPeople })} testId="ghusl-washer-people" />
            </div>
          )}
        </div>
        <div>
          <CheckboxChoice
            legend="Wer soll bei der Waschung dabei sein?"
            help={<ResearchHelp helpKey="ghuslKafan.whoMayBePresent" fallback="ghusl-anwesende" label="Wer soll bei der Waschung dabei sein?" />}
            options={presenceLabels}
            value={w.presence}
            onChange={(presence) => save({ presence })}
            exclusive={["team_only", "family_decides"]}
            testId="ghusl-presence"
          />
          {w.presence.includes("trusted_helper") && (
            <div className="mt-3 ml-8">
              <PersonMultiSelect legend="Welche vertraute Person?" value={w.presencePeople} onChange={(presencePeople) => save({ presencePeople })} testId="ghusl-presence-people" />
            </div>
          )}
        </div>
        <div>
          <div className="flex flex-wrap items-center">
            <Label htmlFor={`${uid}-ghusl-notes`}>Weitere Hinweise zur Waschung (optional)</Label>
            <ResearchHelp helpKey="janazah.ghusl" label="Weitere Hinweise zur Waschung" />
          </div>
          <p className="text-xs text-muted mb-1.5">Zum Beispiel Verletzungen oder eine Operation, auf die das Waschteam achten sollte.</p>
          <GuardedTextarea id={`${uid}-ghusl-notes`} value={w.ghuslNotes} maxLength={2000} onSave={(v) => save({ ghuslNotes: v })} testId="ghusl-notes" />
        </div>
        <div>
          <div className="flex flex-wrap items-center">
            <Label htmlFor={`${uid}-dignity`}>Zusätzliche Wünsche zur Würde (optional)</Label>
            <ResearchHelp helpKey="ghuslKafan.dignityBoundaries" fallback="ghusl-wuerde" label="Zusätzliche Wünsche zur Würde" />
          </div>
          <p className="text-xs text-muted mb-1.5">{notes.dignity ? `${notes.dignity} ` : ""}Hier ist Platz für Persönliches, z. B. „keine Fotos“.</p>
          <GuardedTextarea id={`${uid}-dignity`} value={g.dignityBoundaries} onSave={(v) => setField({ dignityBoundaries: v })} testId="ghusl-dignity" />
        </div>
      </section>

      <section className="space-y-4" aria-labelledby={`${uid}-kafan`}>
        <h3 id={`${uid}-kafan`} className="font-semibold text-base flex flex-wrap items-center">
          Leichentuch (Kafan)
          <HelpTip topic="kafan" />
        </h3>
        <RuleInfo title="Was feststeht" set="kafan" testId="kafan-rules" />
        <RadioChoice legend="Leichentuch" help={<ResearchHelp helpKey="janazah.kafan" label="Leichentuch" />} options={KAFAN_CLOTH_LABELS} value={w.cloth} onChange={(cloth) => save({ cloth })} testId="kafan-cloth" />
        {w.cloth === "own_prepared" && (
          <div className="ml-8">
            <Label htmlFor={`${uid}-cloth-location`}>Wo wird es aufbewahrt?</Label>
            <GuardedInput id={`${uid}-cloth-location`} value={w.clothLocation} maxLength={300} onSave={(v) => save({ clothLocation: v })} testId="kafan-cloth-location" />
          </div>
        )}
        <RadioChoice legend="Duft" options={scentLabels} value={w.scent} onChange={(scent) => save({ scent })} testId="kafan-scent" />
        <div>
          <div className="flex flex-wrap items-center">
            <Label htmlFor={`${uid}-farewell`}>{FAMILY_FAREWELL_LABEL}</Label>
            <ResearchHelp helpKey="ghuslKafan.familyFarewell" label="Abschied der Familie" />
          </div>
          <Select id={`${uid}-farewell`} value={g.familyFarewell} onChange={(e) => setField({ familyFarewell: e.target.value as GhuslKafanWishes["familyFarewell"] })} data-testid="ghusl-farewell">
            <option value="">Noch nicht festgelegt</option>
            <option value="yes">Ja</option>
            <option value="no">Nein</option>
            <option value="conditional">Unter Bedingungen</option>
          </Select>
          {(g.familyFarewell === "conditional" || g.familyFarewellConditions.trim()) && (
            <div className="mt-2">
              <Label htmlFor={`${uid}-conditions`}>Bedingungen</Label>
              <GuardedTextarea id={`${uid}-conditions`} value={g.familyFarewellConditions} onSave={(v) => setField({ familyFarewellConditions: v })} testId="ghusl-farewell-conditions" />
            </div>
          )}
        </div>
        <div>
          <Label htmlFor={`${uid}-notes`}>Zusätzliche Hinweise</Label>
          <GuardedTextarea id={`${uid}-notes`} value={g.notes} onSave={(v) => setField({ notes: v })} testId="ghusl-kafan-notes" />
        </div>
      </section>

      <LegacyEntries items={legacy} onDelete={deleteLegacy} testId="ghusl-legacy" />
    </div>
  );
}
