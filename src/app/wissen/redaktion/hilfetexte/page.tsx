import Link from "next/link";
import { notFound } from "next/navigation";
import { isEditorialPreviewEnabled } from "@/lib/flags/knowledge-preview";
import { allResearchFieldHelp } from "@/lib/help/registry";
import { AREA_NOTE, HELP_FIELD_INFO, REVIEW_LABEL, type FieldHelpEntry, type HelpFieldId } from "@/lib/help/types";
import { HELP_FIELD_REDAKTION } from "@/lib/help/field-ids-redaktion";

/** Decided per request: the preview switch is read at runtime (staging), never baked in at build time. */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Redaktion Hilfetexte — intern",
  robots: { index: false, follow: false },
};

const MODULE_TITLES = { janazah: "Janazah und Bestattung", "ghusl-kafan": "Ghusl und Kafan", krankheit: "Krankheit und Patientenverfügung" } as const;

function Row({ title, children }: { title: string; children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <div>
      <dt className="font-semibold">{title}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function HelpText({ entry }: { entry: FieldHelpEntry }) {
  const info = HELP_FIELD_INFO[entry.id as HelpFieldId];
  const redaktion = HELP_FIELD_REDAKTION[entry.id as HelpFieldId] ?? {};
  return (
    <details className="rounded-xl border border-border bg-card p-4" data-testid="help-text-entry">
      <summary className="cursor-pointer">
        <span className="font-semibold">{info.kurz}</span>{" "}
        <span className="text-xs text-muted">
          {entry.id} · {REVIEW_LABEL[entry.pruefstatus]} · {entry.bereiche.join(", ")}
          {info.status !== "bestehend" ? " · Feld neu vorgeschlagen" : ""}
        </span>
      </summary>
      <dl className="mt-3 space-y-2 text-sm">
        {redaktion.labelBisher && <Row title="Bisherige Beschriftung">{redaktion.labelBisher}</Row>}
        <Row title="Empfehlung der Recherche zum Feld">{redaktion.empfehlung}</Row>
        <Row title="Begriff">{entry.begriff}</Row>
        <Row title="Islamische Vorgabe">{entry.vorgabe}</Row>
        <Row title="Auffassungen">{entry.auffassungen}</Row>
        <Row title="Spielraum">{entry.spielraum}</Row>
        <Row title="Was du entscheidest">{entry.entscheidung}</Row>
        <Row title="Beispiele">{entry.beispiele?.join(" · ")}</Row>
        <Row title="Mit einer Fachperson klären">{entry.fachauskunft}</Row>
        <Row title="Wichtig">{entry.hinweis}</Row>
        <Row title="Ohne Vorschau sichtbar">{entry.unkritisch.length ? entry.unkritisch.map((p) => (p === "begriff" ? "Begriff" : "Was du entscheidest")).join(", ") : "nichts (nur der Hinweis auf die ausstehende Prüfung)"}</Row>
        <Row title="Kennzeichnung">
          {entry.bereiche.filter((b) => b !== "islamisch").map((b) => AREA_NOTE[b as keyof typeof AREA_NOTE]).join(" ") || undefined}
        </Row>
        <Row title="Quellen">
          {entry.quellen.length ? (
            <ul className="list-disc pl-5">
              {entry.quellen.map((q) => (
                <li key={q.text}>
                  {q.href ? (
                    <a href={q.href} className="text-primary underline" target="_blank" rel="noreferrer">
                      {q.text}
                    </a>
                  ) : (
                    q.text
                  )}
                  {q.art ? ` · ${q.art}` : ""}
                  {q.bewertung ? ` · Bewertung: ${q.bewertung}` : ""}
                </li>
              ))}
            </ul>
          ) : undefined}
        </Row>
        <Row title="Artikel im Wissenszentrum">
          {entry.artikelSlug ? (
            <Link href={`/wissen/zentrum/artikel/${entry.artikelSlug}`} className="text-primary underline">
              {entry.artikelSlug}
            </Link>
          ) : (
            "kein passender Beitrag – kein Link"
          )}
        </Row>
        <Row title="Herkunft">{entry.herkunft}</Row>
      </dl>
    </details>
  );
}

/**
 * AP22 EA-09.1/09.2: the 32 researched help texts for form fields, as reviewers need them: every part, the sources,
 * the review state and what is shown without the preview. Never public.
 */
export default function HelpTextsEditorialPage() {
  if (!isEditorialPreviewEnabled()) notFound();
  const entries = allResearchFieldHelp();
  return (
    <div className="max-w-5xl mx-auto px-4 py-10">
      <p className="text-sm">
        <Link href="/wissen/redaktion" className="text-primary underline">
          Zur Redaktion
        </Link>
      </p>
      <h1 className="text-2xl font-bold text-primary mt-2 mb-2">Redaktion: Hilfetexte zu Formularfeldern ({entries.length})</h1>
      <p className="mb-8 text-sm text-muted" data-testid="help-texts-intro">
        Entwürfe aus der Recherche vom 27.11.2026, alle noch nicht fachlich geprüft (keine Fatwa, keine ärztliche oder Rechtsberatung). Ohne Vorschau zeigt
        das Formular keinen Teil eines Hilfetexts mit religiöser, medizinischer oder rechtlicher Aussage, bis er ausdrücklich freigegeben ist
        (Owner-Entscheidung 01.12.2026).
      </p>
      {(Object.keys(MODULE_TITLES) as (keyof typeof MODULE_TITLES)[]).map((m) => {
        const list = entries.filter((e) => HELP_FIELD_INFO[e.id as HelpFieldId].modul === m);
        if (!list.length) return null;
        return (
          <section key={m} className="mb-10" aria-labelledby={`modul-${m}`}>
            <h2 id={`modul-${m}`} className="text-xl font-bold text-primary mb-3">
              {MODULE_TITLES[m]} ({list.length})
            </h2>
            <div className="space-y-3">
              {list.map((e) => (
                <HelpText key={e.id} entry={e} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
