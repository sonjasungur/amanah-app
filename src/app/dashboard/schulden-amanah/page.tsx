"use client";

import { moduleText } from "@/lib/content/module-texts";
import { Disclaimer } from "@/components/ui/disclaimer";
import { RelatedKnowledge } from "@/components/islamic-knowledge/related-knowledge";
import { DebtsEditor } from "@/components/vorsorge/debts-editor";
import { AssetsReference } from "@/components/vorsorge/estate-summary";
import { HelpTip } from "@/components/ui/help-tip";
import { SaveBar } from "@/components/storage/save-bar";

/**
 * AP22 EA-16: the central place for debts, Amanah and open obligations. Janazah, Barzakh, Erbprofil
 * and the filling assistant read from here. Assets stay in the (free) asset overview and are shown.
 */
export default function SchuldenAmanahPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-primary mb-2 flex flex-wrap items-center">Schulden &amp; Amanah <HelpTip topic="schulden-amanah" /></h1>
      <p className="text-muted mb-6">
        {moduleText("schulden-intro")}
      </p>
      <Disclaimer className="mb-6" />
      <RelatedKnowledge
        topics={[
          { area: "faraid", subtopicId: "schulden" },
          { area: "vorsorge", subtopicId: "schulden-dokumentieren" },
        ]}
      />

      <DebtsEditor />
      <div className="mt-6">
        <AssetsReference />
      </div>
      <SaveBar />
    </div>
  );
}
