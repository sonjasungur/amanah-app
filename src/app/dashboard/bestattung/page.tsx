"use client";

import { JanazahModuleNav } from "@/components/modules/janazah-module-nav";
import { BurialDecisionEditor } from "@/components/vorsorge/burial-decision-editor";
import { Card, CardTitle } from "@/components/ui/card";
import { Disclaimer } from "@/components/ui/disclaimer";
import { HelpTip } from "@/components/ui/help-tip";
import { SaveBar } from "@/components/storage/save-bar";

/** AP22 EA-13: same data as the burial step of the Janazah assistant (D-22). */
export default function BestattungPage() {
  return (
    <>
      <JanazahModuleNav />
      <div>
        <h1 className="text-2xl font-bold text-primary mb-2 flex flex-wrap items-center">
          Bestattung / Überführung
          <HelpTip topic="bestattung-ort" />
        </h1>
        <p className="text-muted mb-6">Dein erster Wunsch und eine Alternative, dazu die Unterlagen, die je nach Bundesland oder Zielland gebraucht werden.</p>
        <Disclaimer className="mb-6" />
        <Card>
          <CardTitle>Deine Angaben</CardTitle>
          <p className="text-sm text-muted mb-4">Alle Angaben sind freiwillig und werden automatisch gespeichert. Der Janazah-Assistent zeigt dieselben Angaben.</p>
          <BurialDecisionEditor />
        </Card>
        <SaveBar />
      </div>
    </>
  );
}
