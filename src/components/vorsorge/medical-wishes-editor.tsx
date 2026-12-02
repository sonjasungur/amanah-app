"use client";

import { useId } from "react";
import Link from "next/link";
import type { DocumentStatus, MedicalWishes, MedicalWishesStructured } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { pickDataFields } from "@/lib/store/store-utils";
import { upsertDocument } from "@/lib/vorsorge/documents";
import {
  CARE_GENDER_LABELS,
  CHAPLAINCY_LABELS,
  DIGNITY_LABELS,
  DIGNITY_NOTE,
  DIRECTIVE_STATUS_LABELS,
  DOCTOR_CONTACT_NOTE,
  END_OF_LIFE_RELIGIOUS_LABELS,
  LIFE_SUSTAINING_LABELS,
  MEDICAL_HELP_KEYS as H,
  MEDICAL_LEGACY_LABELS,
  MEDICAL_WISHES_NOTE,
  NOT_A_DIRECTIVE,
  NUTRITION_LABELS,
  NUTRITION_LEGEND,
  ORGAN_DONATION_NOTE,
  RESUSCITATION_LEGEND,
  OPTIONS_UNREVIEWED,
  ORGAN_DONATION_LABELS,
  ORGAN_PRIORITY_LABELS,
  PAIN_SEDATION_LABELS,
  PLACE_OF_DEATH_LABELS,
  RESUSCITATION_LABELS,
  VENTILATION_LABELS,
  directiveDocument,
  directiveStatus,
  hasDirectiveFor,
  healthRepresentative,
  legacyMedicalEntries,
  medicalStructured,
} from "@/lib/vorsorge/medical-wishes";
import { ResearchHelp } from "@/components/vorsorge/research-help";
import { CheckboxChoice, RadioChoice } from "@/components/vorsorge/choice-group";
import { ContactChoice } from "@/components/vorsorge/contact-choice";
import { LegacyEntries } from "@/components/vorsorge/legacy-entries";
import { PersonMultiSelect } from "@/components/vorsorge/person-multi-select";
import { GuardedInput, GuardedTextarea } from "@/components/vorsorge/guarded-text";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";

/**
 * AP22 EA-08: "Krankheit & Patientenverfügung", structured after the research (U1–U10). Wishes only,
 * never a Patientenverfügung. Field help (ⓘ) by the ids of hilfetexte-krankheit.json; the server
 * decides what is released (Strang C). Old free texts stay as "Früher eingetragen".
 */

function Note({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <p className="rounded-xl border border-primary/20 bg-accent-soft/60 p-3 text-sm" data-testid={testId}>
      {children}
    </p>
  );
}

function TextField({ id, label, help, hint, value, onSave, testId, input = false }: { id: string; label: string; help?: React.ReactNode; hint?: string; value: string; onSave: (v: string) => void; testId: string; input?: boolean }) {
  return (
    <div>
      <div className="flex flex-wrap items-center">
        <Label htmlFor={id}>{label}</Label>
        {help}
      </div>
      {hint && <p className="text-xs text-muted mb-1.5">{hint}</p>}
      {input ? (
        <GuardedInput id={id} value={value} maxLength={300} onSave={onSave} testId={testId} />
      ) : (
        <GuardedTextarea id={id} value={value} maxLength={4000} onSave={onSave} testId={testId} />
      )}
    </div>
  );
}

/** Fable K-M3: the emergency card shows the status from the one place where it is entered. */
export function DirectiveStatusReference() {
  const store = useAmanahStore();
  const data = pickDataFields(store);
  const status = directiveStatus(data);
  const location = directiveDocument(data)?.location?.trim();
  return (
    <p className="text-sm" data-testid="directive-status-reference">
      Patientenverfügung: <strong>{status ? DIRECTIVE_STATUS_LABELS[status] : "noch nicht angegeben"}</strong>
      {location ? ` (${location})` : ""}. Eingetragen wird an einem Ort:{" "}
      <Link href="/dashboard/krankheit" className="underline text-primary">
        Wünsche bei Krankheit
      </Link>
      .
    </p>
  );
}

/** Takes the old place over as the place of the Patientenverfügung (one click) and clears the old field. */
function takeOldPlace() {
  const s = useAmanahStore.getState();
  const oldPlace = (s.medicalWishes?.documentLocation ?? "").trim();
  if (!oldPlace) return;
  const doc = directiveDocument(s);
  s.updateSections({
    documents: upsertDocument(s.documents ?? [], "patientenverfuegung", { location: oldPlace, ...(doc?.status ? {} : { status: "vorhanden" as const }) }),
    emergencyCard: { ...s.emergencyCard, hasPatientenverfuegung: doc?.status === "fehlt" ? false : doc?.status === "pruefen" ? s.emergencyCard.hasPatientenverfuegung : true },
    medicalWishes: { ...s.medicalWishes, documentLocation: "" },
  });
}

/** Fable K-N3: when the page is opened, an old place that is not yet taken over is pointed out at the top. */
function OldPlaceHint() {
  const store = useAmanahStore();
  const oldPlace = (store.medicalWishes?.documentLocation ?? "").trim();
  const location = directiveDocument(pickDataFields(store))?.location?.trim() ?? "";
  if (!oldPlace || location) return null;
  return (
    <div className="rounded-xl border border-warning/40 bg-sand/60 p-3 text-sm" data-testid="directive-old-place-hint" role="status">
      <p>
        Du hattest früher einen Ort eingetragen: „{oldPlace}“. Er wird im Ausdruck als „Ort von Dokumenten“ gedruckt, nicht als Ort deiner Patientenverfügung. Liegt dort deine Patientenverfügung?
      </p>
      <Button size="sm" className="mt-2" onClick={takeOldPlace} data-testid="directive-old-place-hint-take">
        Ja, als Ort der Patientenverfügung übernehmen
      </Button>
    </div>
  );
}

/** Status and place of the Patientenverfügung, kept in the document list (D-24), shared with "Wichtige Dokumente". */
export function DirectiveDocumentFields({ withStatus = true }: { withStatus?: boolean }) {
  const uid = useId();
  const store = useAmanahStore();
  const data = pickDataFields(store);
  const status = directiveStatus(data);
  const location = directiveDocument(data)?.location ?? "";
  const oldPlace = (store.medicalWishes?.documentLocation ?? "").trim();

  const saveDoc = (patch: { status?: DocumentStatus | ""; location?: string }) => {
    const s = useAmanahStore.getState();
    const { status: nextStatus, ...rest } = patch;
    const docPatch = { ...rest, ...(nextStatus !== undefined ? { status: nextStatus || undefined } : {}) };
    const update: Parameters<typeof store.updateSections>[0] = { documents: upsertDocument(s.documents ?? [], "patientenverfuegung", docPatch) };
    if (nextStatus !== undefined) update.emergencyCard = { ...s.emergencyCard, hasPatientenverfuegung: hasDirectiveFor(nextStatus, s.emergencyCard.hasPatientenverfuegung) };
    store.updateSections(update);
  };

  return (
    <div className="space-y-4" data-testid="directive-document">
      {withStatus && (
        <RadioChoice
          legend="Hast du eine Patientenverfügung?"
          help={<ResearchHelp helpKey={H.hasPatientenverfuegung} label="Hast du eine Patientenverfügung?" />}
          options={DIRECTIVE_STATUS_LABELS}
          value={status}
          onChange={(v) => saveDoc({ status: v })}
          testId="directive-status"
        />
      )}
      {(!withStatus || status === "vorhanden" || status === "pruefen" || location.trim()) && (
        <TextField
          id={`${uid}-location`}
          label="Wo liegt deine Patientenverfügung?"
          help={<ResearchHelp helpKey={H.documentLocation} label="Wo liegt deine Patientenverfügung?" />}
          hint="Zum Beispiel Ordner zu Hause, bei einer Vertrauensperson, in der Hausarztpraxis. Dieselbe Angabe steht unter „Wichtige Dokumente“."
          value={location}
          onSave={(v) => saveDoc({ location: v })}
          testId="directive-location"
          input
        />
      )}
      {oldPlace && (
        <div className="rounded-xl border border-border bg-sand/40 p-3 text-sm" data-testid="directive-old-place">
          <p className="font-medium">{MEDICAL_LEGACY_LABELS.documentLocation} (früher eingetragen)</p>
          <p className="whitespace-pre-line mt-1 break-words">{oldPlace}</p>
          <p className="text-xs text-muted mt-1">Diese Angabe kann aus dem Ausfüll-Assistenten stammen und allgemein „wichtige Dokumente“ meinen. Sie wird deshalb nicht als Ort der Patientenverfügung gedruckt.</p>
          {!location.trim() && (
            <Button size="sm" variant="ghost" className="mt-1" onClick={takeOldPlace} data-testid="directive-old-place-take">
              Als Ort der Patientenverfügung übernehmen
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const QUESTION_CHIPS = {
  openQuestionsDoctor: ["Was bedeutet meine Krankheit für die Zukunft?", "Welche Behandlungen kommen in Frage?"],
  openQuestionsLawyer: ["Reicht meine Vollmacht auch für Entscheidungen über die Gesundheit?", "Wie schreibe ich eine wirksame Patientenverfügung?"],
  openQuestionsImam: ["Darf ich auf eine belastende Behandlung verzichten?", "Wie bewertet ihr Hirntod und Organspende?"],
} as const;

const QUESTION_LABELS = {
  openQuestionsDoctor: "Offene Fragen an deine Ärztin oder deinen Arzt",
  openQuestionsLawyer: "Offene Fragen an Anwalt oder Notar",
  openQuestionsImam: "Offene Fragen an einen Imam",
} as const;

export function MedicalWishesEditor({ parts = "all" }: { parts?: "all" | "core" }) {
  const uid = useId();
  const store = useAmanahStore();
  const m = store.medicalWishes;
  const w = medicalStructured(m);
  const representative = healthRepresentative(pickDataFields(store));

  const save = (patch: Partial<MedicalWishesStructured>) => {
    const current = useAmanahStore.getState().medicalWishes;
    store.updateField("medicalWishes", { ...current, wishes: { ...medicalStructured(current), ...patch } });
  };
  const setField = (patch: Partial<Omit<MedicalWishes, "wishes">>) => {
    store.updateField("medicalWishes", { ...useAmanahStore.getState().medicalWishes, ...patch });
  };
  const legacy = legacyMedicalEntries(m)
    .filter((e) => e.key !== "documentLocation" || parts === "core")
    .map((e) => ({ id: e.key, label: e.label, value: e.value }));

  return (
    <div className="space-y-8" data-testid="medical-wishes-editor">
      <Note testId="medical-not-directive">
        {MEDICAL_WISHES_NOTE} <span className="text-muted">{OPTIONS_UNREVIEWED}</span>
      </Note>

      {parts === "all" && <OldPlaceHint />}

      {parts === "all" && (
        <section className="space-y-4" aria-labelledby={`${uid}-directive`}>
          <h3 id={`${uid}-directive`} className="font-semibold text-base">Patientenverfügung</h3>
          <DirectiveDocumentFields />
        </section>
      )}

      <section className="space-y-5" aria-labelledby={`${uid}-treatment`}>
        <h3 id={`${uid}-treatment`} className="font-semibold text-base">Wünsche zur Behandlung</h3>
        <p className="text-sm text-muted">{NOT_A_DIRECTIVE} Wähle nur, was du schon weißt. „Ich bin unsicher“ ist eine gute Antwort für ein späteres Gespräch.</p>
        <RadioChoice legend="Wenn Ärzte keine Aussicht auf Besserung mehr sehen: Was ist deine Grundhaltung?" help={<ResearchHelp helpKey={H.lifeSustainingGeneral} label="Grundhaltung" />} options={LIFE_SUSTAINING_LABELS} value={w.lifeSustainingGeneral} onChange={(lifeSustainingGeneral) => save({ lifeSustainingGeneral })} testId="medical-life-sustaining" />
        <RadioChoice legend="Künstliche Beatmung" help={<ResearchHelp helpKey={H.ventilation} label="Künstliche Beatmung" />} options={VENTILATION_LABELS} value={w.ventilation} onChange={(ventilation) => save({ ventilation })} testId="medical-ventilation" />
        <RadioChoice legend={NUTRITION_LEGEND} help={<ResearchHelp helpKey={H.artificialNutrition} label="Künstliche Ernährung und Flüssigkeit" />} options={NUTRITION_LABELS} value={w.artificialNutrition} onChange={(artificialNutrition) => save({ artificialNutrition })} testId="medical-nutrition" />
        <RadioChoice legend={RESUSCITATION_LEGEND} help={<ResearchHelp helpKey={H.resuscitation} label="Wiederbelebung" />} options={RESUSCITATION_LABELS} value={w.resuscitation} onChange={(resuscitation) => save({ resuscitation })} testId="medical-resuscitation" />
        <CheckboxChoice
          legend="Schmerzbehandlung und Sedierung"
          help={<ResearchHelp helpKey={H.painAndSedation} label="Schmerzbehandlung und Sedierung" />}
          options={PAIN_SEDATION_LABELS}
          value={w.painAndSedation}
          exclusive={["talk"]}
          onChange={(painAndSedation) => save({ painAndSedation })}
          testId="medical-pain"
        />
        <TextField id={`${uid}-medical`} label="Was ist dir bei einer Behandlung sonst noch wichtig? (optional)" help={<ResearchHelp helpKey={H.medicalWishes} label="Weitere Wünsche zur Behandlung" />} hint="In eigenen Worten, z. B. Ängste oder Erfahrungen, die Ärzte und Familie kennen sollten." value={m.medicalWishes} onSave={(v) => setField({ medicalWishes: v })} testId="medical-free" />
      </section>

      <section className="space-y-5" aria-labelledby={`${uid}-organ`}>
        <h3 id={`${uid}-organ`} className="font-semibold text-base">Organspende und Lebensende</h3>
        <RadioChoice legend="Organspende" help={<ResearchHelp helpKey={H.organDonation} label="Organspende" />} options={ORGAN_DONATION_LABELS} value={w.organDonation} onChange={(organDonation) => save({ organDonation })} testId="medical-organ" />
        <p className="text-xs text-muted" data-testid="medical-organ-note">{ORGAN_DONATION_NOTE}</p>
        {(w.organDonation === "yes" || w.organDonation === "family_with_imam" || w.organDonationPriority) && (
          <div className="ml-8">
            <RadioChoice legend="Wenn Organspende und deine Wünsche zur Behandlung nicht zusammenpassen: Was soll vorgehen?" options={ORGAN_PRIORITY_LABELS} value={w.organDonationPriority} onChange={(organDonationPriority) => save({ organDonationPriority })} testId="medical-organ-priority" />
          </div>
        )}
        <p className="text-xs text-muted">
          Ob du einen Organspendeausweis hast und wo er liegt, trägst du unter{" "}
          <Link href="/dashboard/dokumente" className="underline text-primary">Wichtige Dokumente</Link> ein.
        </p>
        {parts === "all" && <RadioChoice legend="Wo möchtest du am liebsten sterben, wenn es sich abzeichnet?" help={<ResearchHelp helpKey={H.placeOfDeath} label="Ort am Lebensende" />} options={PLACE_OF_DEATH_LABELS} value={w.placeOfDeath} onChange={(placeOfDeath) => save({ placeOfDeath })} testId="medical-place" />}
      </section>

      <section className="space-y-5" aria-labelledby={`${uid}-religious`}>
        <h3 id={`${uid}-religious`} className="font-semibold text-base">Religiöse Begleitung</h3>
        <CheckboxChoice
          legend="Was wünschst du dir in den letzten Tagen und Stunden?"
          help={<ResearchHelp helpKey={H.religiousWishes} label="Religiöse Wünsche" />}
          options={END_OF_LIFE_RELIGIOUS_LABELS}
          value={w.endOfLifeReligious}
          onChange={(endOfLifeReligious) => save({ endOfLifeReligious })}
          testId="medical-religious"
        />
        <TextField id={`${uid}-religious-free`} label="Weitere religiöse Wünsche (optional)" value={m.religiousWishes} onSave={(v) => setField({ religiousWishes: v })} testId="medical-religious-free" />
        <div>
          <div className="flex flex-wrap items-center">
            <span className="text-sm font-medium">Imam oder Seelsorgerin, die gerufen werden soll</span>
            <ResearchHelp helpKey={H.imamSeelsorge} label="Imam / Seelsorge" />
          </div>
          <ContactChoice
            label="Person aus „Familie & Kontakte“ oder Name"
            id={m.imamSeelsorgeId}
            name={m.imamSeelsorge}
            onChange={(next) => setField({ imamSeelsorge: next.name, imamSeelsorgeId: next.id })}
            testId="medical-imam"
            typedLabel="Name, Gemeinde und Telefon"
          />
        </div>
        <RadioChoice legend="Darf dich die Klinikseelsorge besuchen?" options={CHAPLAINCY_LABELS} value={w.chaplaincy} onChange={(chaplaincy) => save({ chaplaincy })} testId="medical-chaplaincy" />
      </section>

      {parts === "all" && (
        <>
          <section className="space-y-5" aria-labelledby={`${uid}-dignity`}>
            <h3 id={`${uid}-dignity`} className="font-semibold text-base flex flex-wrap items-center">
              Würde und Privatsphäre bei Pflege und Untersuchung
              <ResearchHelp helpKey={H.dignityBoundaries} label="Würde und Privatsphäre" />
            </h3>
            <p className="text-sm text-muted">{DIGNITY_NOTE}</p>
            <RadioChoice legend="Pflege" options={CARE_GENDER_LABELS} value={w.careGender} onChange={(careGender) => save({ careGender })} testId="medical-care-gender" />
            <CheckboxChoice legend="Was dir außerdem wichtig ist" options={DIGNITY_LABELS} value={w.dignity} onChange={(dignity) => save({ dignity })} testId="medical-dignity" />
            <TextField id={`${uid}-dignity-free`} label="Weitere Wünsche zu Würde und Privatsphäre (optional)" value={m.dignityBoundaries} onSave={(v) => setField({ dignityBoundaries: v })} testId="medical-dignity-free" />
          </section>

          <section className="space-y-4" aria-labelledby={`${uid}-doctors`}>
            <h3 id={`${uid}-doctors`} className="font-semibold text-base">Gespräche mit Ärzten</h3>
            <p className="text-sm" data-testid="medical-health-representative">
              Wer für dich in Gesundheitsfragen handeln soll, legst du unter{" "}
              <Link href="/dashboard/vollmacht" className="underline text-primary">Vorsorgevollmacht</Link> fest:{" "}
              <strong>{representative ?? "noch nicht festgelegt"}</strong>.
            </p>
            <PersonMultiSelect
              legend="Vertrauenspersonen für Gespräche mit Ärzten"
              help={<ResearchHelp helpKey={H.whoSpeaksToDoctors} label="Vertrauensperson für Gespräche mit Ärzten" />}
              value={w.doctorContacts}
              onChange={(doctorContacts) => save({ doctorContacts })}
              testId="medical-doctor-contacts"
            />
            <p className="text-xs text-muted">{DOCTOR_CONTACT_NOTE}</p>
          </section>

          <section className="space-y-5" aria-labelledby={`${uid}-questions`}>
            <h3 id={`${uid}-questions`} className="font-semibold text-base">Offene Fragen</h3>
            {(Object.keys(QUESTION_LABELS) as (keyof typeof QUESTION_LABELS)[]).map((key) => (
              <div key={key}>
                <TextField id={`${uid}-${key}`} label={QUESTION_LABELS[key]} help={<ResearchHelp helpKey={H[key]} label={QUESTION_LABELS[key]} />} value={m[key]} onSave={(v) => setField({ [key]: v })} testId={`medical-${key}`} />
                <div className="mt-2 flex flex-wrap gap-2" aria-label="Vorschläge zum Übernehmen">
                  {QUESTION_CHIPS[key].filter((q) => !m[key].includes(q)).map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="rounded-full border border-border px-3 min-h-[44px] text-xs hover:bg-accent-soft"
                      onClick={() => {
                        const current = useAmanahStore.getState().medicalWishes[key];
                        setField({ [key]: current.trim() ? `${current.trim()}\n${q}` : q });
                      }}
                      data-testid={`medical-${key}-chip`}
                    >
                      + {q}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      <LegacyEntries
        items={legacy}
        onDelete={(id) => setField({ [id]: "" } as Partial<MedicalWishes>)}
        testId="medical-legacy"
        intro="Diese Angaben stammen aus der ersten Fassung. Sie bleiben erhalten und erscheinen weiter im Ausdruck, bis du sie löschst. Übertrage, was noch gilt, in die Auswahl oben."
      />
    </div>
  );
}
