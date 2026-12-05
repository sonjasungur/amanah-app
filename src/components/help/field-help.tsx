"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Info, X } from "lucide-react";
import { AREA_LABEL, AREA_NOTE, REVIEW_LABEL, isFieldHelpId, type FieldHelpId, type FieldHelpSource, type FieldHelpView, type HelpArea } from "@/lib/help/types";

/** Help texts change only with a release, so one request per text and page load is enough. */
const cache = new Map<string, Promise<FieldHelpView | null>>();

export function loadFieldHelp(id: FieldHelpId): Promise<FieldHelpView | null> {
  let pending = cache.get(id);
  if (!pending) {
    pending = fetch(`/api/help/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => (body?.help as FieldHelpView | undefined) ?? null)
      .catch(() => null);
    cache.set(id, pending);
    // A failed request may be tried again on the next opening.
    pending.then((v) => {
      if (!v) cache.delete(id);
    });
  }
  return pending;
}

/** For tests. */
export function clearFieldHelpCache() {
  cache.clear();
}

/** One source: the place (linked where the research gives a link), its kind and grading, and the sense in German. */
function SourceLine({ q }: { q: FieldHelpSource }) {
  const label = q.href ? (
    <a href={q.href} className="underline text-primary" target={q.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
      {q.text}
    </a>
  ) : (
    q.text
  );
  const meta = [q.art, q.bewertung ? `Bewertung: ${q.bewertung}` : undefined].filter(Boolean).join(" · ");
  return (
    <span className="block" data-testid="field-help-quelle">
      {label}
      {meta && <span className="block text-xs text-muted">{meta}</span>}
      {q.sinngemaess && <span className="block text-xs">Sinngemäß: {q.sinngemaess}</span>}
    </span>
  );
}

/** Fable 1-M3/1-N1: every part names its subject area in a high-contrast tag (Islam, Medizin, Recht). */
function AreaTags({ areas }: { areas?: HelpArea[] }) {
  if (!areas?.length) return null;
  return (
    <>
      {areas.map((a) => (
        <span key={a} className="ml-1 inline-block rounded border border-foreground/40 px-1.5 text-xs font-semibold text-foreground" data-testid={`field-help-tag-${a}`}>
          {AREA_LABEL[a]}
        </span>
      ))}
    </>
  );
}

function Part({ title, children, testId, areas }: { title: string; children?: React.ReactNode; testId: string; areas?: HelpArea[] }) {
  if (!children) return null;
  return (
    <span className="mt-2 block" data-testid={testId}>
      <b>{title}</b>
      <AreaTags areas={areas} />
      <b>:</b> {children}
    </span>
  );
}

/**
 * AP22 EA-01.3 help module: an ⓘ button next to a field label that opens an explanation below it.
 * Term, Islamic guidance, differing views, room for own decisions, "Was du entscheidest", sources,
 * article link and the review status (always visible). A real button with aria-expanded and
 * aria-controls; Escape closes and returns focus to the button.
 */
export function FieldHelp({ id, label }: { id: FieldHelpId; label: string }) {
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState<FieldHelpView | null | undefined>(undefined);

  // An id the registry does not know (e.g. a field the research merged or dropped) shows no button at all:
  // no request, no error message, no dead link.
  if (!isFieldHelpId(id)) return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !help) {
      setHelp(undefined);
      void loadFieldHelp(id).then(setHelp);
    }
  };
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <span className="contents" data-testid={`field-help-${id}`}>
      <button
        ref={buttonRef}
        type="button"
        className="ml-1 inline-grid h-7 w-7 place-items-center rounded-full text-primary hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Erklärung: ${label}`}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) close();
        }}
      >
        <Info size={18} aria-hidden />
      </button>
      {open && (
        <span
          id={panelId}
          role="region"
          aria-label={`Erklärung: ${label}`}
          aria-busy={help === undefined}
          className="mt-2 mb-2 block basis-full w-full max-w-prose rounded-xl border border-primary/20 bg-accent-soft/60 p-4 text-sm font-normal text-foreground"
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
        >
          <span className="flex items-start justify-between gap-3">
            <span>
              <strong className="text-primary-dark">{label}</strong>
              {/* One help system, two roles: ⓘ = explanation with sources; "?" = neutral fill-in help only. */}
              <span className="block text-xs text-muted" data-testid="field-help-role">Erklärung mit Quellen</span>
            </span>
            <button type="button" aria-label="Erklärung schließen" className="inline-grid h-7 w-7 place-items-center rounded-full text-muted hover:text-foreground" onClick={close}>
              <X size={16} aria-hidden />
            </button>
          </span>
          {help === undefined && <span className="mt-1 block text-muted">Erklärung wird geladen …</span>}
          {help === null && <span className="mt-1 block text-muted">Die Erklärung konnte gerade nicht geladen werden. Bitte später noch einmal öffnen.</span>}
          {help && (
            <>
              {help.begriff && (
                <span className="mt-1 block" data-testid="field-help-begriff">
                  {help.begriff}
                  <AreaTags areas={help.teilBereiche?.begriff} />
                </span>
              )}
              <Part title="Islamische Grundlagen" testId="field-help-vorgabe" areas={help.teilBereiche?.vorgabe}>{help.vorgabe}</Part>
              <Part title="Auffassungen" testId="field-help-auffassungen" areas={help.teilBereiche?.auffassungen}>{help.auffassungen}</Part>
              <Part title="Spielraum" testId="field-help-spielraum" areas={help.teilBereiche?.spielraum}>{help.spielraum}</Part>
              <Part title="Was du entscheidest" testId="field-help-entscheidung" areas={help.teilBereiche?.entscheidung}>{help.entscheidung}</Part>
              {help.beispiele && help.beispiele.length > 0 && (
                <span className="mt-2 block" data-testid="field-help-beispiele">
                  <b>Beispiele</b>
                  <AreaTags areas={help.teilBereiche?.beispiele} />
                  <b>:</b>
                  {help.beispiele.map((b) => (
                    <span key={b} className="mt-1 block pl-3 italic">
                      {b}
                    </span>
                  ))}
                </span>
              )}
              <Part title="Mit einer Fachperson klären" testId="field-help-fachauskunft" areas={help.teilBereiche?.fachauskunft}>{help.fachauskunft}</Part>
              <Part title="Wichtig" testId="field-help-hinweis" areas={help.teilBereiche?.hinweis}>{help.hinweis}</Part>
              {help.restricted && (
                <span className="mt-2 block text-muted" data-testid="field-help-restricted">
                  {help.begriff || help.entscheidung
                    ? "Die ausführliche Erklärung mit Quellen erscheint hier nach der redaktionellen Quellenprüfung."
                    : "Die Erklärung zu diesem Feld erscheint hier nach der redaktionellen Quellenprüfung."}
                </span>
              )}
              {help.quellen.length > 0 && (
                <span className="mt-2 block" data-testid="field-help-quellen">
                  <b>Quellen</b>
                  <AreaTags areas={help.teilBereiche?.quellen} />
                  <b>:</b>
                  <span className="mt-1 block space-y-1">
                    {help.quellen.map((q) => (
                      <SourceLine key={q.text} q={q} />
                    ))}
                  </span>
                </span>
              )}
              {help.artikelHref && (
                <span className="mt-2 block">
                  <Link href={help.artikelHref} className="underline text-primary" data-testid="field-help-artikel">
                    Mehr dazu im Wissenszentrum
                  </Link>
                </span>
              )}
              {help.bereiche.filter((b) => b !== "islamisch").map((b) => (
                <span key={b} className="mt-2 block text-xs font-semibold text-foreground" data-testid={`field-help-bereich-${b}`}>
                  {AREA_NOTE[b as keyof typeof AREA_NOTE]}
                </span>
              ))}
            </>
          )}
          {/* Always visible, also while loading: until a documented review the text counts as unreviewed. */}
          <span className="mt-2 block text-xs font-semibold text-foreground" data-testid="field-help-pruefstatus">
            {REVIEW_LABEL[help?.pruefstatus ?? "ungeprueft"]}
          </span>
          <span className="mt-1 block text-xs text-muted">
            {help?.bereiche.includes("medizinisch")
              ? "Allgemeine Orientierung, keine ärztliche Beratung, keine Rechts- oder Fatwa-Beratung."
              : "Allgemeine Orientierung, keine Rechts- oder Fatwa-Beratung."}
          </span>
        </span>
      )}
    </span>
  );
}
