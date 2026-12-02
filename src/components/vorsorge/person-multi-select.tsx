"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { PersonRef } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { personRefName, toggleMemberRef } from "@/lib/vorsorge/person-refs";
import { assessSecret } from "@/lib/validation/secret-guard";
import { SecretHint } from "@/components/vorsorge/secret-hint";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

/**
 * Several people from "Familie & Kontakte" (D-08). A name can also be typed for someone who is no
 * contact; nobody is added to the contacts automatically (Datenlandkarte E-5).
 */
export function PersonMultiSelect({
  legend,
  value,
  onChange,
  testId,
  allowTyped = true,
  help,
}: {
  legend: string;
  value: readonly PersonRef[];
  onChange: (value: PersonRef[]) => void;
  testId?: string;
  allowTyped?: boolean;
  /** E.g. the ⓘ field help next to the question. */
  help?: ReactNode;
}) {
  const id = useId();
  const members = useAmanahStore((s) => s.familyMembers);
  const [typed, setTyped] = useState("");
  const typedRefs = value.filter((r) => !r.id || !members.some((m) => m.id === r.id));

  // Fable N21: the same check as the printout.
  const typedSecret = assessSecret(typed).level === "block";
  const addTyped = () => {
    const name = typed.trim();
    if (!name || typedSecret || value.some((r) => !r.id && r.name.toLowerCase() === name.toLowerCase())) return;
    onChange([...value, { name: name.slice(0, 200) }]);
    setTyped("");
  };

  return (
    <fieldset data-testid={testId}>
      <legend className="font-medium text-sm mb-2 flex flex-wrap items-center">
        {legend}
        {help}
      </legend>
      {members.length > 0 ? (
        <div className="grid gap-1 sm:grid-cols-2">
          {members.map((m) => (
            <label key={m.id} className="flex items-start gap-3 min-h-[44px] text-sm">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 shrink-0"
                checked={value.some((r) => r.id === m.id)}
                onChange={() => onChange(toggleMemberRef(value, m))}
                data-testid={testId ? `${testId}-member-${m.id}` : undefined}
              />
              <span>
                {m.name}
                {m.relation ? <span className="text-muted"> ({m.relation})</span> : null}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">
          Noch keine Personen in{" "}
          <Link href="/dashboard/personen" className="underline text-primary">
            Familie &amp; Kontakte
          </Link>
          . Dort angelegte Personen kannst du hier auswählen.
        </p>
      )}
      {typedRefs.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Weitere Personen">
          {typedRefs.map((r) => (
            <li key={`${r.id ?? ""}${r.name}`} className="flex items-center gap-1 rounded-full border border-border bg-sand/40 px-3 py-1 text-sm">
              {personRefName(r, members)}
              {r.id && <span className="text-xs text-muted">(nicht mehr in Kontakten)</span>}
              <button type="button" className="ml-1 rounded-full p-1" aria-label={`${r.name} entfernen`} onClick={() => onChange(value.filter((x) => x !== r))}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {allowTyped && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <Label htmlFor={`${id}-typed`} className="text-xs">Person, die nicht in deinen Kontakten steht</Label>
            <Input
              id={`${id}-typed`}
              value={typed}
              maxLength={200}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTyped();
                }
              }}
              data-testid={testId ? `${testId}-typed` : undefined}
            />
            <SecretHint value={typed} />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={addTyped} disabled={!typed.trim() || typedSecret}>
            Hinzufügen
          </Button>
        </div>
      )}
    </fieldset>
  );
}
