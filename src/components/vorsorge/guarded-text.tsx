"use client";

import { forwardRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { findSecretLike } from "@/lib/validation/secret-like";
import { Input, Textarea } from "@/components/ui/input";

type Common = { value: string; onSave: (value: string) => void; testId?: string; describedBy?: string };

/**
 * Fable N2: a free text that does not save input looking like a password, PIN or account number,
 * like the asset and debt forms. While a new entry looks like one, it stays only in the field (with a
 * message) and the stored value is kept. A stored old value is never refused: it is shown with the
 * message, and outputs withhold it as before.
 */
function useGuard(value: string, onSave: (v: string) => void) {
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  // A draft only belongs to the stored value it started from; a change elsewhere replaces it.
  const shown = draft && draft.base === value ? draft.text : value;
  const findings = findSecretLike(shown);
  const change = (next: string) => {
    if (findSecretLike(next).length) {
      setDraft({ base: value, text: next });
      return;
    }
    setDraft(null);
    onSave(next);
  };
  return { shown, findings, change, blocked: Boolean(draft && draft.base === value && findings.length) };
}

function Message({ findings, blocked, id }: { findings: { message: string }[]; blocked: boolean; id?: string }) {
  if (!findings.length) return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger mt-1" data-testid="guarded-text-error">
      {findings[0].message} {blocked ? "Diese Eingabe wird nicht gespeichert." : "Bitte entfernen; es wird nicht gedruckt."}
    </p>
  );
}

export const GuardedTextarea = forwardRef<HTMLTextAreaElement, Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange">>(
  function GuardedTextarea({ value, onSave, testId, describedBy, id, ...rest }, ref) {
    const g = useGuard(value, onSave);
    const errorId = id ? `${id}-secret` : undefined;
    return (
      <>
        <Textarea ref={ref} id={id} {...rest} value={g.shown} onChange={(e) => g.change(e.target.value)} aria-invalid={g.findings.length > 0 || undefined} aria-describedby={[describedBy, g.findings.length ? errorId : undefined].filter(Boolean).join(" ") || undefined} data-testid={testId} />
        <Message findings={g.findings} blocked={g.blocked} id={errorId} />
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
        <Input ref={ref} id={id} {...rest} value={g.shown} onChange={(e) => g.change(e.target.value)} aria-invalid={g.findings.length > 0 || undefined} aria-describedby={[describedBy, g.findings.length ? errorId : undefined].filter(Boolean).join(" ") || undefined} data-testid={testId} />
        <Message findings={g.findings} blocked={g.blocked} id={errorId} />
      </>
    );
  },
);
