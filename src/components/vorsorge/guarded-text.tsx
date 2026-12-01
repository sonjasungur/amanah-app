"use client";

import { forwardRef, useEffect, useId, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ART_LABELS, BLOCKED_MESSAGE, WARN_MESSAGE, assessSecret, removeSicher, type SecretHit } from "@/lib/validation/secret-guard";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";

type Common = { value: string; onSave: (value: string) => void; testId?: string; describedBy?: string };

/**
 * Fable R5/N19: a protected free text is saved only when the person leaves the field (blur), never on
 * every key. Then the whole text is checked (lib/validation/secret-guard.ts):
 * - "block" (IBAN, card number, PIN, password …): nothing of this change is saved; the text stays in
 *   the field with a clear warning until the number or code is removed.
 * - "warn": saved, with the note that it will not be printed.
 * A stored old value is never refused; it is shown with the matching message.
 */
/** Fields whose change was refused (owner order: warn before leaving). Ids only, never the text. */
const refusedFields = new Set<string>();
const listeners = new Set<() => void>();

/** True while any protected field holds a refused change (e.g. for "Weiter" in the assistant). */
export function hasRefusedGuardedFields(): boolean {
  return refusedFields.size > 0;
}

function setRefusedField(id: string, on: boolean) {
  const had = refusedFields.has(id);
  if (on) refusedFields.add(id);
  else refusedFields.delete(id);
  if (had !== on) listeners.forEach((l) => l());
}

function useGuard(value: string, onSave: (v: string) => void) {
  const fieldId = useId();
  // The text being edited lives only in this component (not in the store or localStorage), tied to
  // the stored value it started from; a change elsewhere replaces it.
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  const [refused, setRefused] = useState<{ base: string; text: string } | null>(null);
  const shown = draft && draft.base === value ? draft.text : value;
  const assessment = assessSecret(shown);
  const blocked = Boolean(refused && refused.base === value && refused.text === shown && assessment.level === "block");
  const pending = Boolean(draft && draft.base === value && draft.text !== value && assessment.level === "block");

  useEffect(() => {
    setRefusedField(fieldId, pending);
    if (!pending) return;
    // Owner order: warn when leaving the page with a change that was not saved.
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      setRefusedField(fieldId, false);
    };
  }, [fieldId, pending]);

  const change = (next: string) => setDraft({ base: value, text: next });
  const save = (text: string) => {
    setDraft(null);
    setRefused(null);
    onSave(text);
  };
  const commit = () => {
    if (!draft || draft.base !== value || draft.text === value) return;
    if (assessSecret(draft.text).level === "block") {
      setRefused({ base: value, text: draft.text });
      return;
    }
    save(draft.text);
  };
  /** Owner order: offer to save without the marked part ("[entfernt]"), never drop the rest silently. */
  const saveWithoutMarked = () => save(removeSicher(shown));
  return { shown, assessment, change, commit, blocked, pending, saveWithoutMarked };
}

/** The text with the found parts marked and named (shown only in this field's message). */
function Marked({ text, hits }: { text: string; hits: SecretHit[] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const h of hits) {
    if (h.start > at) parts.push(text.slice(at, h.start));
    parts.push(
      <mark key={h.start} className={h.klasse === "sicher" ? "bg-danger/20 text-danger rounded px-0.5" : "bg-warning/20 rounded px-0.5"} data-testid="guarded-text-mark">
        {text.slice(h.start, h.ende)} <span className="text-xs font-semibold">[{ART_LABELS[h.art]}]</span>
      </mark>,
    );
    at = h.ende;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <span className="block whitespace-pre-wrap break-words rounded border border-border bg-card px-2 py-1 mt-1 text-sm text-foreground">{parts}</span>;
}

function Message({ g, id }: { g: ReturnType<typeof useGuard>; id?: string }) {
  const { assessment, blocked, pending, shown } = g;
  if (assessment.level === "none") return null;
  if (assessment.level === "warn") {
    return (
      <p id={id} role="status" className="text-sm mt-1 text-warning" data-testid="guarded-text-error">
        {assessment.message} {WARN_MESSAGE}
      </p>
    );
  }
  return (
    <div id={id} role="alert" className="text-sm mt-1 text-danger" data-testid="guarded-text-error">
      <p className="font-semibold" data-testid="guarded-text-blocked">
        {assessment.message} {blocked || pending ? BLOCKED_MESSAGE : "Gespeicherter älterer Eintrag; er wird nicht gedruckt. Bitte entfernen."}
      </p>
      <Marked text={shown} hits={assessment.hits} />
      <Button type="button" size="sm" variant="outline" className="mt-1" onMouseDown={(e) => e.preventDefault()} onClick={g.saveWithoutMarked} data-testid="guarded-text-save-without">
        Ohne markierten Teil speichern
      </Button>
    </div>
  );
}

export const GuardedTextarea = forwardRef<HTMLTextAreaElement, Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">>(
  function GuardedTextarea({ value, onSave, testId, describedBy, id, ...rest }, ref) {
    const g = useGuard(value, onSave);
    const errorId = id ? `${id}-secret` : undefined;
    return (
      <>
        <Textarea
          ref={ref}
          id={id}
          {...rest}
          value={g.shown}
          onChange={(e) => g.change(e.target.value)}
          onBlur={g.commit}
          aria-invalid={g.assessment.level === "block" || undefined}
          data-unsaved={g.pending ? "true" : undefined}
          aria-describedby={[describedBy, g.assessment.level !== "none" ? errorId : undefined].filter(Boolean).join(" ") || undefined}
          data-testid={testId}
        />
        <Message g={g} id={errorId} />
      </>
    );
  },
);

export const GuardedInput = forwardRef<HTMLInputElement, Common & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">>(
  function GuardedInput({ value, onSave, testId, describedBy, id, ...rest }, ref) {
    const g = useGuard(value, onSave);
    const errorId = id ? `${id}-secret` : undefined;
    return (
      <>
        <Input
          ref={ref}
          id={id}
          {...rest}
          value={g.shown}
          onChange={(e) => g.change(e.target.value)}
          onBlur={g.commit}
          aria-invalid={g.assessment.level === "block" || undefined}
          data-unsaved={g.pending ? "true" : undefined}
          aria-describedby={[describedBy, g.assessment.level !== "none" ? errorId : undefined].filter(Boolean).join(" ") || undefined}
          data-testid={testId}
        />
        <Message g={g} id={errorId} />
      </>
    );
  },
);
