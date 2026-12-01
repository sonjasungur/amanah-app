"use client";

import { useId } from "react";
import type { JanazahStructuredWishes, JanazahWishes } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import {
  DELAY_LABELS,
  ISLAMIC_BURIAL_CONFIRMATION,
  NOTIFY_GROUP_LABELS,
  NOTIFY_WAY_LABELS,
  PRAYER_PLACE_NOTE,
  PRAYER_WISH_LABELS,
  SCHOOL_LABELS,
  WOMEN_LABELS,
  clearedLegacyValue,
  janazahStructured,
  legacyJanazahEntries,
} from "@/lib/vorsorge/janazah-wishes";
import { CheckboxChoice, RadioChoice } from "@/components/vorsorge/choice-group";
import { LegacyEntries } from "@/components/vorsorge/legacy-entries";
import { PersonMultiSelect } from "@/components/vorsorge/person-multi-select";
import { RuleInfo, useOptionNotes, usePrayerPlaceSource } from "@/components/vorsorge/rule-info";
import { GuardedInput } from "@/components/vorsorge/guarded-text";
import { Label } from "@/components/ui/input";
import { HelpTip } from "@/components/ui/help-tip";
import { ResearchHelp } from "@/components/vorsorge/research-help";

function useJanazahWishes() {
  const store = useAmanahStore();
  const j = store.janazahWishes;
  const w = janazahStructured(j);
  const save = (patch: Partial<JanazahStructuredWishes>) => {
    const current = useAmanahStore.getState().janazahWishes;
    store.updateField("janazahWishes", { ...current, wishes: { ...janazahStructured(current), ...patch } });
  };
  const setField = (patch: Partial<Omit<JanazahWishes, "wishes" | "burial">>) => {
    store.updateField("janazahWishes", { ...useAmanahStore.getState().janazahWishes, ...patch });
  };
  return { j, w, save, setField };
}

function JanazahLegacy({ keys, testId }: { keys: readonly (keyof JanazahWishes)[]; testId: string }) {
  const { j, setField } = useJanazahWishes();
  const items = legacyJanazahEntries(j)
    .filter((e) => keys.includes(e.key as keyof JanazahWishes))
    .map((e) => ({ id: e.key, label: e.label, value: e.value }));
  return <LegacyEntries items={items} testId={testId} onDelete={(key) => setField({ [key]: clearedLegacyValue(key) } as Partial<JanazahWishes>)} />;
}

/** EA-11.2: a confirmation, not a yes/no choice (JGK-A01, B01, C01). */
function IslamicBurialConfirmation() {
  const { j, setField } = useJanazahWishes();
  return (
    <label className="flex items-start gap-3 min-h-[44px] text-sm rounded-xl border border-border p-3" data-testid="janazah-islamic-confirmation">
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0"
        checked={j.islamicBurialDesired === true}
        onChange={(e) => setField({ islamicBurialDesired: e.target.checked ? true : null })}
        data-testid="janazah-islamic-confirmation-input"
      />
      <span>
        <b>{ISLAMIC_BURIAL_CONFIRMATION}</b>
        <ResearchHelp helpKey="janazah.islamicBurialDesired" label="Bestattung nach islamischen Regeln" />
        <span className="block text-muted">Eine Bestätigung für Familie und Behörden, keine Wahl zwischen Möglichkeiten.</span>
        {j.islamicBurialDesired === false && <span className="block text-muted mt-1">Früher eingetragen: „Islamische Bestattung gewünscht?“ – Nein.</span>}
      </span>
    </label>
  );
}

/** Fast burial is the rule; asked is only what matters more when a choice must be made (JGK-C05). */
function DelayChoice() {
  const { w, save } = useJanazahWishes();
  return <RadioChoice legend="Wenn abgewogen werden muss: Was ist dir wichtiger?" help={<ResearchHelp helpKey="janazah.noUnnecessaryDelay" label="Zügige Bestattung" />} options={DELAY_LABELS} value={w.delayPriority} onChange={(delayPriority) => save({ delayPriority })} testId="janazah-delay" />;
}

/** EA-12.2: one field for mosque or community; an earlier differing entry can be taken over. */
function MosqueField() {
  const uid = useId();
  const { j, setField } = useJanazahWishes();
  return (
    <div>
      <div className="flex flex-wrap items-center">
        <Label htmlFor={`${uid}-mosque`}>Moschee oder Gemeinde (Totengebet und Ansprechpartner)</Label>
        <HelpTip topic="moschee-bestatter" />
        <ResearchHelp helpKey="janazah.preferredMosque" label="Moschee oder Gemeinde" />
      </div>
      <p className="text-xs text-muted mb-1.5">Ein Feld für beides. Gebetet wird je nach Gemeinde in der Moschee, auf einem Gebetsplatz oder auf dem Friedhof.</p>
      <GuardedInput id={`${uid}-mosque`} value={j.preferredMosque} onSave={(v) => setField({ preferredMosque: v })} testId="janazah-preferredMosque-input" />
      {!j.preferredMosque.trim() && j.mosqueCommunity.trim() && (
        <p className="text-xs text-muted mt-1" data-testid="janazah-mosque-legacy">
          Früher eingetragen: {j.mosqueCommunity}{" "}
          <button type="button" className="underline text-primary" onClick={() => setField({ preferredMosque: j.mosqueCommunity.trim() })}>
            übernehmen
          </button>
        </p>
      )}
    </div>
  );
}

/** For the guided Vorsorge: confirmation, priority and mosque, the same data as in the Janazah assistant. */
export function JanazahCoreChoices() {
  return (
    <div className="space-y-6" data-testid="janazah-core-choices">
      <IslamicBurialConfirmation />
      <DelayChoice />
      <MosqueField />
    </div>
  );
}

/**
 * AP22 EA-12.1 / D-08: who should be informed. People come from "Familie & Kontakte"; groups and the
 * way of informing are a choice. The old free text stays as "Früher eingetragen".
 * Field help: hilfetexte-janazah.json key janazah.peopleToNotify (registry: Strang C).
 */
export function JanazahNotifyEditor() {
  const { w, save } = useJanazahWishes();
  const notes = useOptionNotes();
  return (
    <div className="space-y-5" data-testid="janazah-notify-editor">
      <PersonMultiSelect legend="Personen, die informiert werden sollen" help={<ResearchHelp helpKey="janazah.peopleToNotify" label="Personen, die informiert werden sollen" />} value={w.notifyPeople} onChange={(notifyPeople) => save({ notifyPeople })} testId="janazah-notify-people" />
      <CheckboxChoice legend="Gruppen, die informiert werden sollen" options={NOTIFY_GROUP_LABELS} value={w.notifyGroups} onChange={(notifyGroups) => save({ notifyGroups })} testId="janazah-notify-groups" />
      <CheckboxChoice
        legend="Wie sollen sie informiert werden?"
        options={NOTIFY_WAY_LABELS}
        value={w.notifyWays}
        onChange={(notifyWays) => save({ notifyWays })}
        exclusive={["inner_circle"]}
        testId="janazah-notify-ways"
      />
      {notes.notify && <p className="text-xs text-muted" data-testid="janazah-notify-note">{notes.notify}</p>}
      <JanazahLegacy keys={["peopleToNotify"]} testId="janazah-notify-legacy" />
    </div>
  );
}

/**
 * AP22 EA-11/12/14: the prayer step. The prayer itself, the fast burial and the right of women to
 * attend the prayer are fixed and shown as information. Asked is only what is open: what matters more
 * when a choice must be made, the legal school, wishes for the prayer, the mosque (one field, EA-12.2),
 * people to include and the attitude towards the women of the family (never a ban).
 * Field help: hilfetexte-janazah.json keys janazah.islamicBurialDesired, janazah.noUnnecessaryDelay,
 * janazah.janazahPrayer, janazah.preferredMosque, neu.rechtsschule, neu.frauenTeilnahme (registry: Strang C).
 */
export function JanazahPrayerEditor() {
  const uid = useId();
  const { w, save } = useJanazahWishes();
  const placeSource = usePrayerPlaceSource();
  return (
    <div className="space-y-6" data-testid="janazah-prayer-editor">
      <RuleInfo title="Was feststeht" set="prayer" testId="janazah-prayer-rules" />

      <IslamicBurialConfirmation />

      <DelayChoice />

      <RadioChoice
        legend="Nach welcher Rechtsschule sollen Waschung, Leichentuch und Gebet möglichst ausgeführt werden?"
        help={<ResearchHelp helpKey="neu.rechtsschule" label="Rechtsschule" />}
        options={SCHOOL_LABELS}
        value={w.school}
        onChange={(school) => save({ school })}
        testId="janazah-school"
      />

      <div>
        <CheckboxChoice legend="Wünsche zum Totengebet" help={<><HelpTip topic="janazah-gebet" /><ResearchHelp helpKey="janazah.janazahPrayer" label="Wünsche zum Totengebet" /></>} options={PRAYER_WISH_LABELS} value={w.prayerWishes} onChange={(prayerWishes) => save({ prayerWishes })} exclusive={["none"]} testId="janazah-prayer-wishes" />
        {w.prayerWishes.includes("leader") && (
          <div className="mt-2 ml-8">
            <Label htmlFor={`${uid}-leader`}>Wer soll das Gebet leiten, falls möglich?</Label>
            <GuardedInput id={`${uid}-leader`} value={w.prayerLeader} maxLength={200} onSave={(v) => save({ prayerLeader: v })} testId="janazah-prayer-leader" />
          </div>
        )}
        <p className="mt-2 rounded-lg bg-warning/5 border border-warning/30 px-3 py-2 text-sm" role="note" data-testid="janazah-prayer-place-note">
          {PRAYER_PLACE_NOTE}
          {placeSource && <span className="block mt-1 text-xs text-muted" data-testid="janazah-prayer-place-source">{placeSource}</span>}
        </p>
      </div>

      <MosqueField />

      <PersonMultiSelect legend="Personen, die ausdrücklich einbezogen werden sollen" help={<ResearchHelp helpKey="janazah.peopleToInclude" label="Personen, die einbezogen werden sollen" />} value={w.includePeople} onChange={(includePeople) => save({ includePeople })} testId="janazah-include-people" />

      <div className="space-y-3">
        <RuleInfo title="Frauen beim Totengebet und am Grab" set="women" testId="janazah-women-rules" />
        <RadioChoice legend="Teilnahme der Frauen meiner Familie und Freundinnen" help={<ResearchHelp helpKey="neu.frauenTeilnahme" label="Teilnahme der Frauen" />} options={WOMEN_LABELS} value={w.womenParticipation} onChange={(womenParticipation) => save({ womenParticipation })} testId="janazah-women" />
      </div>

      <JanazahLegacy keys={["noUnnecessaryDelay", "janazahPrayer", "peopleToInclude"]} testId="janazah-prayer-legacy" />
    </div>
  );
}

/**
 * Fable M3: the Janazah document often goes to mosque and funeral director. Debts, Amanah and
 * donation wishes from other areas are printed there only when the person switches this on (off by default).
 */
export function EstatePrintChoice() {
  const { w, save } = useJanazahWishes();
  return (
    <label className="flex items-start gap-3 min-h-[44px] text-sm rounded-xl border border-border p-3" data-testid="janazah-estate-print">
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0"
        checked={w.includeEstateInPrint === true}
        onChange={(e) => save({ includeEstateInPrint: e.target.checked })}
        data-testid="janazah-estate-print-input"
      />
      <span>
        <b>Schulden und Spenden ins Janazah-Dokument aufnehmen</b>
        <span className="block text-muted">
          Das Janazah-Dokument geht oft an Moschee und Bestatter. Ohne diese Auswahl steht dort nur ein Verweis auf die eigenen Dokumente.
        </span>
      </span>
    </label>
  );
}
