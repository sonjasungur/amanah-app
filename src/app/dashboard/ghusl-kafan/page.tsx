"use client";

import { JanazahModuleNav } from "@/components/modules/janazah-module-nav";
import { GhuslKafanEditor } from "@/components/vorsorge/ghusl-kafan-editor";
import { Card, CardTitle } from "@/components/ui/card";
import { Disclaimer } from "@/components/ui/disclaimer";
import { HelpTip } from "@/components/ui/help-tip";
import { SaveBar } from "@/components/storage/save-bar";

/** AP22 EA-11.2: same data as the Ghusl step of the Janazah assistant (D-20, D-21). */
export default function GhuslKafanPage() {
  return (
    <>
      <JanazahModuleNav />
      <div>
        <h1 className="text-2xl font-bold text-primary mb-2 flex flex-wrap items-center">
          Ghusl &amp; Kafan
          <HelpTip topic="ghusl" />
        </h1>
        <p className="text-muted mb-6">Waschung und Leichentuch: Du wählst, wo es Spielraum gibt. Feste Regeln erscheinen nach der redaktionellen Quellenprüfung als Information, jeweils mit Quelle.</p>
        <Disclaimer type="islamic" className="mb-6" />
        <Card>
          <CardTitle>Deine Angaben</CardTitle>
          <p className="text-sm text-muted mb-4">Alle Angaben sind freiwillig und werden automatisch gespeichert. Der Janazah-Assistent zeigt dieselben Angaben.</p>
          <GhuslKafanEditor />
        </Card>
        <SaveBar />
      </div>
    </>
  );
}
