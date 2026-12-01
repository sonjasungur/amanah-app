"use client";

import { Info } from "lucide-react";
import { RULES_URL, type OptionNoteId, type RuleResponse, type RuleSetId } from "@/lib/vorsorge/unreviewed";
import { useUnreviewed } from "@/lib/vorsorge/use-unreviewed";

/**
 * Fixed rules shown as information, never as a choice (AP22 EA-11.2). The texts are an unreviewed
 * draft: they are loaded from the server and appear only with the preview switch (staging, local).
 * Without it, a short neutral line stands in their place; the choices below stay usable.
 */
export function RuleInfo({ title, set, testId }: { title: string; set: RuleSetId; testId?: string }) {
  const result = useUnreviewed<RuleResponse>(RULES_URL);
  if (result === undefined || result === null) return null;
  if (!result.preview) {
    return (
      <p className="rounded-xl border border-border px-4 py-3 text-sm text-muted" role="note" data-testid={testId ? `${testId}-restricted` : undefined}>
        Die religiösen Erläuterungen zu diesem Teil erscheinen hier nach der fachlichen Prüfung. Bis dahin klären Imam, Gemeinde oder Waschteam die Einzelheiten.
      </p>
    );
  }
  return (
    <div className="rounded-xl border border-primary/20 bg-accent-soft px-4 py-3 text-sm" role="note" data-testid={testId}>
      <p className="font-semibold text-foreground flex items-center gap-2">
        <Info size={16} className="text-primary shrink-0" aria-hidden /> {title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-foreground">
        {result.rules[set].map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted" data-testid={testId ? `${testId}-review` : undefined}>
        Noch nicht fachlich geprüft. Zur Orientierung, keine Fatwa.
      </p>
    </div>
  );
}

/** Unreviewed remarks on options (Fable M6): only with the preview switch, otherwise nothing. */
export function useOptionNotes(): Partial<Record<OptionNoteId, string>> {
  const result = useUnreviewed<RuleResponse>(RULES_URL);
  return result && result.preview ? result.notes : {};
}

/** Adds a remark to a neutral label, e.g. "Kampfer" → "Kampfer (wie überliefert)". */
export function withNote<T extends string>(labels: Record<T, string>, key: NoInfer<T>, note: string | undefined, dash = false): Record<T, string> {
  return note ? { ...labels, [key]: dash ? `${labels[key]} – ${note}` : `${labels[key]} (${note})` } : labels;
}
