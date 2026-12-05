"use client";

import { forwardRef, useEffect, useId, useRef, useState, useSyncExternalStore, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ART_LABELS, BLOCKED_MESSAGE, WARN_MESSAGE, assessSecret, removeSicher, withoutStartedSecret, type SecretHit } from "@/lib/validation/secret-guard";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";

type Common = { value: string; onSave: (value: string) => void; testId?: string; describedBy?: string };

/**
 * Fable R5/N19/S3: a protected free text is saved when the person leaves the field (blur), when the
 * page is hidden or closed (visibilitychange, pagehide, beforeunload) and when the field goes away
 * (navigation in the app) – never on every key. Each time the whole text is checked first
 * (lib/validation/secret-guard.ts). While the tab is only hidden, a text with any hit is not saved
 * in between; if a change is refused later, a state saved in between goes back to the value before
 * the editing began (Fable U2):
 * - "block" (IBAN, card number, PIN, password …): nothing of this change is saved; the text stays in
 *   the field with a clear warning until the number or code is removed.
 * - "warn": saved, with the note that it will not be printed.
 * A stored old value is never refused; it is shown with the matching message.
 */
/** Fields whose change was refused (owner order: warn before leaving). Ids only, never the text. */
const refusedFields = new Set<string>();
const listeners = new Set<() => void>();

export const LEAVE_WITH_REFUSED_MESSAGE = "Ein Feld enthält eine Nummer oder einen Code und wurde nicht gespeichert. Seite trotzdem verlassen?";

/** Links inside the app while a change is refused: ask first (the browser asks itself for closing and reloading). */
function confirmInAppLink(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const a = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
  if (window.confirm(LEAVE_WITH_REFUSED_MESSAGE)) return;
  event.preventDefault();
  event.stopPropagation();
}

/** True while any protected field holds a refused change (e.g. for "Weiter" in the assistant). */
export function hasRefusedGuardedFields(): boolean {
  return refusedFields.size > 0;
}

/** Fields holding typed text that is not saved yet (owner order K1). Ids only, never the text. */
const openFields = new Set<string>();
const openListeners = new Set<() => void>();
const subscribeOpen = (listener: () => void) => {
  openListeners.add(listener);
  return () => void openListeners.delete(listener);
};
const anyOpen = () => openFields.size > 0;

/** True while a protected field holds typed or refused text: nothing may then be shown as "saved". */
export function useHasOpenGuardedDrafts(): boolean {
  return useSyncExternalStore(subscribeOpen, anyOpen, () => false);
}

function setOpenField(id: string, on: boolean) {
  const had = openFields.has(id);
  if (on) openFields.add(id);
  else openFields.delete(id);
  if (had !== on) openListeners.forEach((l) => l());
}

function setRefusedField(id: string, on: boolean) {
  const had = refusedFields.has(id);
  const before = refusedFields.size;
  if (on) refusedFields.add(id);
  else refusedFields.delete(id);
  if (before === 0 && refusedFields.size > 0) document.addEventListener("click", confirmInAppLink, true);
  if (before > 0 && refusedFields.size === 0) document.removeEventListener("click", confirmInAppLink, true);
  if (had !== on) listeners.forEach((l) => l());
}

function useGuard(value: string, onSave: (v: string) => void) {
  const fieldId = useId();
  // The text being edited lives only in this component (not in the store or localStorage), tied to
  // the stored value it started from; a change elsewhere replaces it.
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  const [refused, setRefused] = useState<{ base: string; text: string } | null>(null);
  // Fable V1: the stored text lost a saved beginning of the refused number.
  const [trimmed, setTrimmed] = useState(false);
  const shown = draft && draft.base === value ? draft.text : value;
  const assessment = assessSecret(shown);
  const blocked = Boolean(refused && refused.base === value && refused.text === shown && assessment.level === "block");
  const pending = Boolean(draft && draft.base === value && draft.text !== value && assessment.level === "block");

  const open = Boolean(draft && draft.base === value && draft.text !== value);
  useEffect(() => {
    setOpenField(fieldId, open);
    if (!open) return;
    return () => setOpenField(fieldId, false);
  }, [fieldId, open]);

  useEffect(() => {
    setRefusedField(fieldId, pending);
    if (!pending) return;
    return () => setRefusedField(fieldId, false);
  }, [fieldId, pending]);

  // Fable U2: one editing session from the first change to a successful save. It remembers the stored
  // value at its start and whether a harmless intermediate state was saved on the way (tab switch).
  const session = useRef<{ start: string; interim: boolean } | null>(null);
  /** A refused text stays in the field; a state saved during this session goes back to its start. */
  const refuse = (text: string, current: string, save: (v: string) => void): string => {
    const s = session.current;
    const reverted = s?.interim && current !== s.start ? s.start : current;
    // Fable V1: also without a session (saved on leaving the field before, then completed): a beginning
    // of the refused number in the stored text is cut out, the rest stays.
    const base = withoutStartedSecret(reverted, text);
    if (base !== reverted) setTrimmed(true);
    if (base !== current) {
      save(base);
      if (s) s.interim = false;
    }
    setDraft({ base, text });
    setRefused({ base, text });
    return base;
  };

  // Fable S3: the latest state for the page events below, which outlive a render.
  const latest = useRef({ draft, value, onSave, refuse });
  useEffect(() => {
    latest.current = { draft, value, onSave, refuse };
  });
  useEffect(() => {
    /**
     * Saves an open change after the check. `final`: the page or the field goes away (a "verdacht" text
     * is saved then, as on leaving the field); otherwise (tab hidden) only a text without any hit is
     * saved in between, so no beginning of a number stays stored (Fable U2). False when refused.
     */
    const settle = (final: boolean) => {
      const { draft: d, value: v, onSave: save, refuse: refuseNow } = latest.current;
      if (!d || d.base !== v || d.text === v) return true;
      const level = assessSecret(d.text).level;
      if (level === "block") {
        const base = refuseNow(d.text, v, save);
        latest.current = { ...latest.current, value: base, draft: { base, text: d.text } };
        return false;
      }
      if (!final && level !== "none") return true;
      latest.current = { ...latest.current, value: d.text };
      save(d.text);
      if (final) session.current = null;
      else if (session.current) session.current.interim = true;
      return true;
    };
    // Owner order: warn when leaving the page with a change that cannot be saved.
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (settle(true)) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const pageHide = () => settle(false);
    const hidden = () => {
      if (document.visibilityState === "hidden") settle(false);
    };
    // Capture: before the store sends what is pending while the page goes away (use-amanah-store.ts).
    window.addEventListener("beforeunload", beforeUnload, true);
    window.addEventListener("pagehide", pageHide, true);
    document.addEventListener("visibilitychange", hidden, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload, true);
      window.removeEventListener("pagehide", pageHide, true);
      document.removeEventListener("visibilitychange", hidden, true);
      // The field goes away (navigation in the app, closing a step): save what passes the check.
      settle(true);
    };
  }, []);

  const change = (next: string) => {
    session.current ??= { start: value, interim: false };
    setDraft({ base: value, text: next });
  };
  const save = (text: string) => {
    setDraft(null);
    setRefused(null);
    setTrimmed(false);
    session.current = null;
    onSave(text);
  };
  const commit = () => {
    if (!draft || draft.base !== value || draft.text === value) return;
    if (assessSecret(draft.text).level === "block") {
      refuse(draft.text, value, onSave);
      return;
    }
    save(draft.text);
  };
  /** Owner order: offer to save without the marked part ("[entfernt]"), never drop the rest silently. */
  const saveWithoutMarked = () => save(removeSicher(shown));
  return { shown, assessment, change, commit, blocked, pending, saveWithoutMarked, trimmed };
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
      {(blocked || pending) && g.trimmed && (
        <p className="text-xs mt-0.5" data-testid="guarded-text-trimmed">
          Nummernanfang entfernt: Der zuvor gespeicherte Anfang dieser Nummer wurde aus dem gespeicherten Text genommen. Der vollständige Text steht nur hier im Feld.
        </p>
      )}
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
