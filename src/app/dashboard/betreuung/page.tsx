"use client";

import { moduleText } from "@/lib/content/module-texts";
import { ModulePage } from "@/components/modules/module-page";
import { PersonPicker } from "@/components/vorsorge/person-picker";
import { CareDirectiveChoices } from "@/components/vorsorge/care-directive-editor";
import { Card, CardTitle } from "@/components/ui/card";
import { careDirectiveFields } from "@/lib/modules/fields";

export default function BetreuungPage() {
  return (
    <ModulePage
      help="betreuungsverfuegung"
      title="Betreuungsverfügung"
      description={moduleText("betreuung-intro")}
      section="careDirective"
      fields={careDirectiveFields}
      disclaimerType="legal"
      intro={
        <Card className="mb-6 p-5" data-testid="person-pickers">
          <CardTitle className="text-base">Aus Familie &amp; Kontakte übernehmen</CardTitle>
          <p className="text-sm text-muted mb-3">Gewählte Personen bleiben verbunden: Änderst du sie in „Familie &amp; Kontakte“, ändert sich der Eintrag hier mit.</p>
          <div className="grid gap-4 sm:grid-cols-2">
          <PersonPicker field="preferredGuardian" label="Gewünschter Betreuer" />
          </div>
          <div className="mt-5">
            {/* Fable 1-M1: choices instead of free text; the texts below are additional notes. */}
            <CareDirectiveChoices />
          </div>
        </Card>
      }
    />
  );
}
