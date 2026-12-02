"use client";

import Link from "next/link";
import type { BarzakhFirstCheck } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { BARZAKH_FIRST_CHECKS } from "@/lib/vorsorge/care-barzakh";
import { CheckboxChoice } from "@/components/vorsorge/choice-group";

const LABELS = Object.fromEntries(Object.entries(BARZAKH_FIRST_CHECKS).map(([k, v]) => [k, v.label])) as Record<BarzakhFirstCheck, string>;

/** Fable 1-M1 (EA-01.2): what the family should check first, as a list with links to where it is entered. */
export function BarzakhFirstChecks() {
  const store = useAmanahStore();
  const value = store.barzakhPlan.firstChecks ?? [];
  const janazahExclusions = store.janazahWishes.culturalExclusions.trim();
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border p-4" data-testid="barzakh-first-checks">
        <CheckboxChoice
          legend="Was soll deine Familie zuerst prüfen?"
          options={LABELS}
          value={value}
          onChange={(firstChecks) => store.updateField("barzakhPlan", { ...useAmanahStore.getState().barzakhPlan, firstChecks })}
          testId="barzakh-first-check"
        />
        {value.length > 0 && (
          <p className="mt-2 text-sm">
            Die Einzelheiten stehen an einem Ort:{" "}
            {value.map((c, i) => (
              <span key={c}>
                {i > 0 && ", "}
                <Link href={BARZAKH_FIRST_CHECKS[c].href} className="underline text-primary">
                  {BARZAKH_FIRST_CHECKS[c].label}
                </Link>
              </span>
            ))}
            .
          </p>
        )}
      </section>
      <section className="rounded-xl border border-border p-4" data-testid="barzakh-cultural-reference">
        <h3 className="font-semibold text-sm">Kulturelle Praktiken, die du nicht möchtest</h3>
        <p className="mt-1 text-sm whitespace-pre-line break-words">{janazahExclusions || <span className="text-muted">Noch nichts eingetragen.</span>}</p>
        <p className="mt-2 text-sm">
          Eingetragen wird an einem Ort:{" "}
          <Link href="/dashboard/janazah?schritt=5" className="underline text-primary">
            Janazah-Wünsche, Persönliches
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
