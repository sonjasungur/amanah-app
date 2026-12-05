"use client";

import Link from "next/link";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { CARE_HOUSING_LABELS } from "@/lib/vorsorge/care-barzakh";
import { religiousSummary } from "@/lib/vorsorge/medical-wishes";
import { RadioChoice } from "@/components/vorsorge/choice-group";
import { ContactChoice } from "@/components/vorsorge/contact-choice";

/**
 * Fable 1-M1 (EA-01.2): the care directive with choices. The person who should not be appointed comes
 * from "Familie & Kontakte" (D-10, D-31); the religious wishes of "Krankheit" are shown, not asked
 * again (D-27). Old texts stay in their fields.
 */
export function CareDirectiveChoices() {
  const store = useAmanahStore();
  const c = store.careDirective;
  const religious = religiousSummary(store.medicalWishes);
  const set = (patch: Partial<typeof c>) => store.updateField("careDirective", { ...useAmanahStore.getState().careDirective, ...patch });
  return (
    <div className="space-y-5" data-testid="care-directive-choices">
      <ContactChoice
        label="Wer soll nicht zum Betreuer bestellt werden?"
        id={c.excludedGuardianId}
        name={c.excludedGuardian}
        onChange={(next) => set({ excludedGuardian: next.name, excludedGuardianId: next.id })}
        testId="care-excluded"
      />
      <RadioChoice legend="Wo möchtest du leben, wenn du Pflege brauchst?" options={CARE_HOUSING_LABELS} value={c.careHousing ?? ""} onChange={(careHousing) => set({ careHousing })} testId="care-housing" />
      <section className="rounded-xl border border-border p-4" data-testid="care-religious-reference">
        <h3 className="font-semibold text-sm">Deine religiösen Wünsche und Wünsche zur Würde bei Krankheit</h3>
        {religious.length ? (
          <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
            {religious.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">Noch nichts ausgewählt.</p>
        )}
        <p className="mt-2 text-sm">
          Eingetragen wird an einem Ort:{" "}
          <Link href="/dashboard/krankheit" className="underline text-primary">
            Wünsche bei Krankheit
          </Link>
          . Was nur für eine Betreuung gilt, kannst du unten ergänzen.
        </p>
      </section>
    </div>
  );
}
