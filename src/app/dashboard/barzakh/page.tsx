"use client";

import { ModulePage } from "@/components/modules/module-page";
import { CentralLegacyTexts, DonationsReference, NotifyReference, ObligationsReference, SingleLegacyText } from "@/components/vorsorge/estate-summary";
import { BarzakhFirstChecks } from "@/components/vorsorge/barzakh-choices";
import { barzakhFields } from "@/lib/modules/fields";

/** AP22 D-14/D-16: debts, Amanah and Sadaqa Jariya are read from their central places, not asked again. */
export default function BarzakhPage() {
  return (
    <ModulePage
      title="Barzakh-Plan"
      description="Bereite vor, was deine Familie nach deinem Tod zuerst prüfen und erledigen soll."
      section="barzakhPlan"
      fields={barzakhFields}
      disclaimerType="islamic"
      intro={
        <div className="mb-6 space-y-4" data-testid="barzakh-central-references">
          <BarzakhFirstChecks />
          <ObligationsReference title="Schulden und Amanah, die deine Familie klären soll" />
          <DonationsReference />
          <NotifyReference />
          <CentralLegacyTexts sections={["barzakhPlan"]} testId="barzakh-central-legacy" />
          <SingleLegacyText section="barzakhPlan" field="peopleToContact" label="Barzakh: Kontaktpersonen" movedTo={{ label: "Janazah-Wünsche, Benachrichtigung", href: "/dashboard/janazah?schritt=1" }} testId="barzakh-contacts-legacy" />
          {/* D-19: cultural exclusions are entered once, in the Janazah wishes. */}
          <SingleLegacyText section="barzakhPlan" field="culturalExclusions" label="Barzakh: Kulturelle Praktiken, die ich nicht möchte" movedTo={{ label: "Janazah-Wünsche, Persönliches", href: "/dashboard/janazah?schritt=5" }} testId="barzakh-cultural-legacy" />
        </div>
      }
    />
  );
}
