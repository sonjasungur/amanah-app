"use client";

import { moduleText } from "@/lib/content/module-texts";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Lock, Printer } from "lucide-react";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { pickDataFields } from "@/lib/store/store-utils";
import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { isTestamentPreparationEnabled } from "@/lib/flags/testament-preparation";
import { PART_LABELS, PREPARATION_STEPS, isStepRelevant, readStepValue, schoolState, stepIndexAfter, writeCountValue, writeStepValue, type PreparationStep, type StepContext } from "@/lib/testament/steps";
import { janazahStructured, SCHOOL_LABELS } from "@/lib/vorsorge/janazah-wishes";
import { childCounts } from "@/lib/testament/children";
import { DonationsReference } from "@/components/vorsorge/estate-summary";
import { donationSummary } from "@/lib/vorsorge/estate";
import { sanitizeForOutput } from "@/lib/vorsorge/output-sanitize";
import { buildLawyerQuestions } from "@/lib/testament/lawyer-questions";
import { toFaraidInput } from "@/lib/testament/faraid-mapping";
import type { FaraidCaseInput } from "@/lib/inheritance/types";
import { abrufMeldung } from "@/lib/release/abruf-meldung";
/**
 * Rule-set status and hints are decided on the server (page.tsx). The calculation never runs in the browser, its rule
 * texts and the unreviewed legal and religious hints are not part of the client bundle (Fable Strang C A1; Owner
 * 02.12.2026, subject-area release lock).
 */
import type { FaraidRegelwerkStatus, VorbereitungHinweise } from "@/lib/release/erbrecht-typen";
import { BequestEditor, BequestSummary } from "@/components/testament/bequest-editor";
import { AssetPrintEntries, ASSET_PRINT_NOTICE } from "@/components/print/asset-print-view";

/**
 * Fable N8: the legal school is asked once. A school chosen in the Janazah wishes is used here and the
 * question is skipped; "Gemeinde" or "weiß ich nicht" there does not answer it.
 */
function stepContext(prep: Parameters<typeof schoolState>[0], janazahWishes: Parameters<typeof janazahStructured>[0]): StepContext & { schoolConflict?: string } {
  const s = schoolState(prep, janazahStructured(janazahWishes).school);
  return s.known ? { knownSchool: s.known } : s.conflict ? { schoolConflict: s.conflict } : {};
}

function LockedNotice() {
  return (
    <Card className="max-w-2xl" data-testid="testament-preparation-locked">
      <div className="flex items-center gap-2 mb-2">
        <Lock size={18} className="text-primary" aria-hidden />
        <CardTitle>Testament-Vorbereitung – in Vorbereitung</CardTitle>
      </div>
      <p className="text-sm text-muted">
        Dieser Bereich wird erst freigeschaltet, wenn Inhalt und Ablauf rechtlich und fachlich geprüft sind. Bis dahin kannst du dein{" "}
        <Link href="/dashboard/testament" className="text-primary underline">Erbprofil</Link> festhalten.
      </p>
    </Card>
  );
}

export type { FaraidRegelwerkStatus, VorbereitungHinweise };

export function TestamentVorbereitung({ regelwerk, hinweise }: { regelwerk: FaraidRegelwerkStatus; hinweise: VorbereitungHinweise }) {
  const store = useAmanahStore();
  const prep = store.testamentPreparation;
  const ctx = stepContext(prep, store.janazahWishes);
  const steps = useMemo(() => PREPARATION_STEPS.filter((s) => isStepRelevant(prep, s, ctx)), [prep, ctx]);

  if (!isTestamentPreparationEnabled()) return <LockedNotice />;

  const index = Math.min(prep.currentStep, steps.length);
  const step = steps[index];
  // AB-3: the usage hint is always shown; the legal or religious statement comes from the server (released or replacement).
  const aussage = step ? hinweise.schrittAussage[step.id] : undefined;
  const save = (next: typeof prep) => store.updateField("testamentPreparation", next);
  const go = (to: number) => save({ ...prep, currentStep: Math.max(0, Math.min(to, steps.length)) });

  return (
    <div className="space-y-6 max-w-2xl">
      <header className="flex flex-wrap items-start justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-primary mb-1">Testament vorbereiten</h1>
          <p className="text-sm text-muted">Vorbereitung für das Gespräch mit Anwalt oder Notar. Hier entsteht kein Testament.</p>
        </div>
      </header>

      <div className="no-print">
        <Progress value={(index / steps.length) * 100} />
        <p className="text-xs text-muted mt-1" data-testid="preparation-progress">
          {index < steps.length ? `Frage ${index + 1} von ${steps.length} · ${PART_LABELS[step.part]}` : "Zusammenfassung"}
        </p>
      </div>

      {step ? (
        <Card data-testid={`preparation-step-${step.id}`}>
          <CardTitle className="text-lg">{step.question}</CardTitle>
          {step.help && <p className="text-sm text-muted mt-1" data-testid="preparation-step-help">{step.help}</p>}
          {aussage && <p className="text-sm text-muted mt-1" data-testid="preparation-step-aussage">{aussage}</p>}
          <div className="mt-4 space-y-2">
            {step.type === "choice" &&
              step.options!.map((o) => (
                <Button
                  key={o.value}
                  type="button"
                  variant={readStepValue(prep, step) === o.value ? "primary" : "outline"}
                  className="w-full justify-start"
                  onClick={() => {
                    const next = writeStepValue(prep, step, o.value);
                    save({ ...next, currentStep: stepIndexAfter(next, step.id, 1, ctx) });
                  }}
                >
                  {o.label}
                </Button>
              ))}
            {step.type === "bequests" && (
              <BequestEditor
                bequests={prep.personalWishes.bequests}
                prozentHinweis={hinweise.prozentHinweis}
                onChange={(bequests) => save({ ...prep, personalWishes: { ...prep.personalWishes, bequests } })}
              />
            )}
            {step.type === "text" && (
              <Input aria-label={step.question} value={readStepValue(prep, step)} onChange={(e) => save(writeStepValue(prep, step, e.target.value))} />
            )}
            {step.type === "count" && <CountStep step={step} />}
            {step.id === "charity" && <DonationsReference />}
            {step.id === "school" && ctx.schoolConflict && (
              <p role="alert" className="text-sm text-warning" data-testid="school-conflict">{ctx.schoolConflict}</p>
            )}
            {(step.id === "minorChildren" || step.id === "hasChildren") &&
              childCounts(pickDataFields(store)).contradictions.filter((c) => c.includes("minderjährige")).map((c) => (
                <p key={c} role="alert" className="text-sm text-warning" data-testid="minor-children-conflict">{c}. Bitte prüfe beide Angaben.</p>
              ))}
            {step.type === "textarea" && (
              <Textarea aria-label={step.question} value={readStepValue(prep, step)} onChange={(e) => save(writeStepValue(prep, step, e.target.value))} />
            )}
          </div>
          <div className="mt-6 flex justify-between">
            <Button type="button" variant="outline" size="sm" onClick={() => go(index - 1)} disabled={index === 0}>
              <ArrowLeft size={14} className="mr-1" aria-hidden /> Zurück
            </Button>
            <Button type="button" size="sm" onClick={() => go(index + 1)} data-testid="preparation-next">
              {step.type === "choice" ? "Überspringen" : "Weiter"} <ArrowRight size={14} className="ml-1" aria-hidden />
            </Button>
          </div>
        </Card>
      ) : (
        <PreparationSummary onEdit={() => go(0)} regelwerk={regelwerk} hinweise={hinweise} />
      )}
    </div>
  );
}

/**
 * Owner decision 01.12.2026: the number of sons or daughters, asked directly. A profile value is
 * offered, never copied silently; a contradiction with the profile or the contacts is shown.
 */
function CountStep({ step }: { step: PreparationStep }) {
  const store = useAmanahStore();
  const data = pickDataFields(store);
  const prep = data.testamentPreparation;
  const value = readStepValue(prep, step);
  const children = childCounts(data);
  const suggested = children.suggestion ? (step.field === "sonsCount" ? children.suggestion.sons : children.suggestion.daughters) : null;
  const save = (raw: string) => store.updateField("testamentPreparation", writeCountValue(prep, step, raw));
  return (
    <div className="space-y-2" data-testid={`count-step-${step.field}`}>
      <Input type="number" inputMode="numeric" min={0} max={30} aria-label={step.question} value={value} onChange={(e) => save(e.target.value)} className="max-w-[8rem]" data-testid={`count-input-${step.field}`} />
      {value === "" && suggested !== null && (
        <div className="rounded-xl border border-border bg-accent-soft px-3 py-2 text-sm" data-testid="count-suggestion">
          Im Erbprofil steht: <b>{suggested}</b>{" "}
          <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => save(String(suggested))}>
            Übernehmen
          </Button>
        </div>
      )}
      {children.contradictions.map((c) => (
        <p key={c} role="alert" className="text-sm text-warning" data-testid="count-contradiction">
          {c}. Bitte prüfe beide Angaben.
        </p>
      ))}
    </div>
  );
}

function PreparationSummary({ onEdit, regelwerk, hinweise }: { onEdit: () => void; regelwerk: FaraidRegelwerkStatus; hinweise: VorbereitungHinweise }) {
  // Fable RC-L6: every free text of the conversation paper (wishes, charitable wishes, persons, countries, assets) goes
  // through the output check, not only the asset annex.
  const data = sanitizeForOutput(pickDataFields(useAmanahStore()));
  const prep = data.testamentPreparation;
  const questions = buildLawyerQuestions(data);
  const mapping = toFaraidInput(data);
  const facts = PREPARATION_STEPS.filter((s) => s.part === "legalFacts" && isStepRelevant(prep, s));
  const schoolCtx = stepContext(prep, data.janazahWishes);
  const known = schoolCtx.knownSchool as keyof typeof SCHOOL_LABELS | undefined;
  const childWarnings = childCounts(data).contradictions;

  return (
    <div className="space-y-4" data-testid="preparation-summary">
      <p className="rounded-lg border-2 border-warning bg-warning/10 p-3 text-sm font-semibold">
        Gesprächsunterlage – kein Testament. {moduleText("testament-form-print")}
      </p>

      <Card>
        <CardTitle className="text-base">1. Persönliche Wünsche</CardTitle>
        <p className="text-sm whitespace-pre-wrap">{prep.personalWishes.wishes || "—"}</p>
        <p className="text-sm whitespace-pre-wrap mt-2">Sadaqa Jariya (zentral eingetragen): {donationSummary(data).join("; ") || "—"}</p>
        <p className="text-sm whitespace-pre-wrap mt-2">Wohltätig, zusätzlich: {prep.personalWishes.charitableWishes || "—"}</p>
        <BequestSummary bequests={prep.personalWishes.bequests} prozentHinweis={hinweise.prozentHinweis} gelehrtenfrage={hinweise.gelehrtenfrage} />
        {prep.personalWishes.executorPerson && <p className="text-sm mt-2">Wunsch Testamentsvollstreckung: {prep.personalWishes.executorPerson}</p>}
        {prep.personalWishes.guardianPerson && <p className="text-sm mt-2">Wunsch Vormund: {prep.personalWishes.guardianPerson}</p>}
        {prep.personalWishes.guardianExcluded && <p className="text-sm mt-2">Nicht als Vormund: {prep.personalWishes.guardianExcluded}</p>}
      </Card>

      <Card data-testid="preparation-islamic-model">
        <CardTitle className="text-base">2. Islamische Erbwünsche (Modellinformation)</CardTitle>
        <p className="text-sm">Wunsch nach islamischer Verteilung: {prep.islamicModel.wantsIslamicDistribution || "—"} · Rechtsschule: {known ? `${SCHOOL_LABELS[known]} (aus den Janazah-Wünschen)` : prep.islamicModel.preferredSchool || "—"}</p>
        {schoolCtx.schoolConflict && <p role="alert" className="text-sm text-warning" data-testid="summary-school-conflict">{schoolCtx.schoolConflict}</p>}
        {childWarnings.map((c) => (
          <p key={c} role="alert" className="text-sm text-warning" data-testid="summary-child-conflict">{c}</p>
        ))}
        {prep.islamicModel.hasChildren === "ja" && (
          <p className="text-sm" data-testid="preparation-children">
            Kinder: {prep.islamicModel.sonsCount ?? "—"} Söhne, {prep.islamicModel.daughtersCount ?? "—"} Töchter
          </p>
        )}
        {prep.islamicModel.wantsIslamicDistribution === "nein" ? (
          <p className="text-sm text-muted mt-2" data-testid="faraid-not-wanted">Du hast keine islamische Verteilung gewünscht. Deshalb wird hier keine Modellrechnung gezeigt.</p>
        ) : (
          <>
        {"missing" in mapping && <p className="text-sm text-muted mt-2">Für eine Modellrechnung fehlen: {mapping.missing.join(", ")}.</p>}
        {"input" in mapping &&
          (regelwerk.freigegeben ? (
            <Modellrechnung input={mapping.input} />
          ) : (
            <p className="text-sm text-muted mt-2" data-testid="faraid-locked">
              {`Die Modellrechnung ist gesperrt, bis das Regelwerk von qualifizierten Gelehrten geprüft und fachlich freigegeben ist (Regelwerk ${regelwerk.id} ${regelwerk.version}).`}
            </p>
          ))}
          </>
        )}
      </Card>

      <Card>
        <CardTitle className="text-base">3. Angaben für das deutsche Recht</CardTitle>
        <dl className="text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {facts.map((s) => (
            <div key={s.id} className="contents">
              <dt className="text-muted">{s.question}</dt>
              <dd>{s.options?.find((o) => o.value === readStepValue(prep, s))?.label ?? (readStepValue(prep, s) || "—")}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card data-testid="preparation-lawyer-questions">
        <CardTitle className="text-base">4. Fragen an Anwalt oder Notar</CardTitle>
        <p className="text-sm text-muted mb-2" data-testid="lawyer-questions-note">Diese Fragen enthalten keine rechtliche Einschätzung. Was gilt, klärt die Kanzlei.</p>
        <ul className="list-disc pl-5 text-sm space-y-1">
          {questions.map((q) => (
            <li key={q.id}>
              {q.question}
              {hinweise.normen[q.normId ?? q.id] && <span className="text-muted"> ({hinweise.normen[q.normId ?? q.id]})</span>}
            </li>
          ))}
        </ul>
        {hinweise.normenErsatz && <p className="text-xs text-muted mt-2" data-testid="lawyer-norms-locked">Normhinweise: {hinweise.normenErsatz}</p>}
      </Card>

      <Card>
        <CardTitle className="text-base">5. Rechtlich freigegebene Dokumente</CardTitle>
        <p className="text-sm text-muted">Keine. Wasiyya erstellt keine Testamente und prüft keine Rechtslage.</p>
      </Card>

      {/* Printed on its own page: what exists is not connected to who should receive it. */}
      <section className="print-page space-y-3 border-t-2 border-dashed border-border pt-4" data-testid="preparation-assets" aria-labelledby="preparation-assets-heading">
        <h2 id="preparation-assets-heading" className="text-lg font-bold text-primary">Anlage: Vermögensbestandsaufnahme (keine Verfügung)</h2>
        <p className="text-sm font-semibold">Diese Anlage gehört nicht zu deinen Wünschen oben. Sie ist kein Testament und bestimmt nichts darüber, wer etwas erhält.</p>
        <p className="text-xs text-muted">{ASSET_PRINT_NOTICE}</p>
        <AssetPrintEntries assets={data.assets} />
        <Link href="/dashboard/vermoegen" className="no-print text-sm text-primary font-semibold hover:underline inline-flex items-center min-h-[44px]">
          Bestandsaufnahme ändern
        </Link>
      </section>

      <div className="flex flex-wrap gap-2 no-print">
        <Button type="button" variant="outline" size="sm" onClick={onEdit}>Antworten ändern</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
          <Printer size={14} className="mr-1" aria-hidden /> Gesprächsunterlage drucken
        </Button>
      </div>
    </div>
  );
}

type ModellAntwort =
  | { status: "calculated"; anteile: { label: string; anzahl: number; gesamt: string; jePerson: string }[]; schritte: string[]; regelwerk: { id: string; version: string; reviewedBy?: string; reviewedAt?: string } }
  | { status: "blocked"; gruende: string[] }
  | { status: "meldung"; text: string };

/**
 * Only rendered when the server has released the rule set. The result (shares and rule texts) comes from
 * POST /api/testament/modellrechnung; the server checks the release again on every request (fail-closed).
 */
function Modellrechnung({ input }: { input: FaraidCaseInput }) {
  const [antwort, setAntwort] = useState<ModellAntwort | null>(null);
  const [laedt, setLaedt] = useState(false);
  const abrufen = async () => {
    setLaedt(true);
    try {
      const r = await fetch("/api/testament/modellrechnung", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      setAntwort(r.ok ? ((await r.json()) as ModellAntwort) : { status: "meldung", text: abrufMeldung(r.status) });
    } catch {
      setAntwort({ status: "meldung", text: abrufMeldung(0) });
    } finally {
      setLaedt(false);
    }
  };
  if (!antwort || antwort.status === "meldung") {
    return (
      <div className="mt-2">
        <p className="text-sm text-muted" data-testid="faraid-privacy">Für die Modellinformation gehen die Angaben zur Familie (Anzahl und Ja/Nein, keine Namen) zur Berechnung an den Server. Dort werden sie nicht gespeichert.</p>
        <Button type="button" variant="outline" size="sm" className="mt-1" onClick={abrufen} disabled={laedt} data-testid="faraid-request">
          Modellinformation abrufen
        </Button>
        {antwort && <p className="text-sm text-muted mt-2" role="alert" data-testid="faraid-message">{antwort.text}</p>}
      </div>
    );
  }
  if (antwort.status === "blocked") {
    return (
      <ul className="text-sm text-muted mt-2 list-disc pl-5" data-testid="faraid-blocked">
        {antwort.gruende.map((g) => <li key={g}>{g}</li>)}
      </ul>
    );
  }
  return (
    <div className="mt-3" data-testid="faraid-model-result">
      <dl className="text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {antwort.anteile.map((a) => (
          <div key={a.label} className="contents">
            <dt className="text-muted">{a.label}{a.anzahl > 1 ? ` (${a.anzahl})` : ""}</dt>
            <dd>{a.gesamt}{a.anzahl > 1 ? ` (je ${a.jePerson})` : ""}</dd>
          </div>
        ))}
      </dl>
      <details className="text-xs text-muted mt-2">
        <summary className="cursor-pointer">So rechnet das Modell</summary>
        <ul className="list-disc pl-5 mt-1 space-y-1">{antwort.schritte.map((s) => <li key={s}>{s}</li>)}</ul>
      </details>
      <p className="text-xs text-muted mt-2">
        Modellinformation nach dem Regelwerk {antwort.regelwerk.id} {antwort.regelwerk.version}, geprüft von {antwort.regelwerk.reviewedBy} am {antwort.regelwerk.reviewedAt}. Kein Testament und keine Rechtsauskunft.
      </p>
    </div>
  );
}
