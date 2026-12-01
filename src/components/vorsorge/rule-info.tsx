import { Info } from "lucide-react";

/**
 * Fixed rules shown as information, never as a choice (AP22 EA-11.2). Religious content of the
 * research is an unreviewed draft, so the box always says so (EA-01.4).
 */
export function RuleInfo({ title, rules, testId, reviewed = false }: { title: string; rules: readonly string[]; testId?: string; reviewed?: boolean }) {
  return (
    <div className="rounded-xl border border-primary/20 bg-accent-soft px-4 py-3 text-sm" role="note" data-testid={testId}>
      <p className="font-semibold text-foreground flex items-center gap-2">
        <Info size={16} className="text-primary shrink-0" aria-hidden /> {title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-foreground">
        {rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {!reviewed && <p className="mt-2 text-xs text-muted" data-testid={testId ? `${testId}-review` : undefined}>Noch nicht fachlich geprüft. Zur Orientierung, keine Fatwa.</p>}
    </div>
  );
}
