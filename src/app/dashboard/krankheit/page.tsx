"use client";

import { Card, CardTitle } from "@/components/ui/card";
import { Disclaimer } from "@/components/ui/disclaimer";
import { HelpTip } from "@/components/ui/help-tip";
import { SaveBar } from "@/components/storage/save-bar";
import { MedicalWishesEditor } from "@/components/vorsorge/medical-wishes-editor";

/** AP22 EA-08: wishes for serious illness, structured; never a Patientenverfügung (EA-08.4, Fable 8-M1). */
export default function KrankheitPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-primary mb-2 flex flex-wrap items-center">
        Wünsche bei Krankheit
        <HelpTip topic="patientenverfuegung" />
      </h1>
      <p className="text-muted mb-6">Halte fest, was dir bei schwerer Krankheit wichtig ist, und wo deine Patientenverfügung liegt, falls du eine hast. Deine Angaben hier sind keine Patientenverfügung.</p>
      <Disclaimer type="legal" className="mb-6" />
      <Card>
        <CardTitle>Deine Angaben</CardTitle>
        <p className="text-sm text-muted mb-4">Alle Angaben sind freiwillig und werden automatisch gespeichert.</p>
        <MedicalWishesEditor />
      </Card>
      <SaveBar />
    </div>
  );
}
