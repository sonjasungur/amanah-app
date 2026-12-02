"use client";

import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { ModulePage } from "@/components/modules/module-page";
import { inheritanceFields } from "@/lib/modules/fields";
import { useState } from "react";
import { INHERITANCE_POINTS_NOTICE, inheritanceConversationPoints } from "@/lib/domain/validation";
import type { AmpelErgebnis } from "@/lib/release/erbrecht-typen";
import { abrufMeldung } from "@/lib/release/abruf-meldung";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { AlertTriangle, CheckCircle, Info } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils/cn";
import { RelatedKnowledge } from "@/components/islamic-knowledge/related-knowledge";
import { AssetsReference, CentralLegacyTexts, DonationsReference, ObligationsReference } from "@/components/vorsorge/estate-summary";
import { donationSummary, profileAssetHints } from "@/lib/vorsorge/estate";

/** D-13: the profile answers stay the person's own; differences to the asset overview are only pointed out. */
function ProfileAssetHints() {
  const store = useAmanahStore();
  const hints = profileAssetHints({ inheritanceProfile: store.inheritanceProfile, assets: store.assets });
  if (!hints.length) return null;
  return (
    <div className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm" role="note" data-testid="profile-asset-hints">
      <p className="font-medium">Bitte prüfen</p>
      <ul className="mt-1 list-disc pl-5 space-y-1">
        {hints.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Keyword traffic light (AB-5): rules, codes and texts stay on the server. Only when the flag and every text are
 * released (page.tsx) the person can ask for the hints; the six profile fields go to POST /api/testament/ampel, the
 * answer holds the released texts. Until then the neutral conversation points are shown.
 */
const statusConfig = {
  green: { bg: "bg-success/10 border-success/30", text: "text-success", icon: CheckCircle },
  yellow: { bg: "bg-warning/10 border-warning/30", text: "text-warning", icon: Info },
  red: { bg: "bg-danger/10 border-danger/30", text: "text-danger", icon: AlertTriangle },
};

function InheritanceHints() {
  const p = useAmanahStore((s) => s.inheritanceProfile);
  const [ergebnis, setErgebnis] = useState<AmpelErgebnis | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(false);
  const abrufen = async () => {
    setLaedt(true);
    setMeldung(null);
    try {
      const body = { desiredWasiyyah: p.desiredWasiyyah, desiredSadaqaJariya: p.desiredSadaqaJariya, stepchildren: p.stepchildren, nonMuslimRelatives: p.nonMuslimRelatives, foreignProperty: p.foreignProperty, companyGmbH: p.companyGmbH };
      const r = await fetch("/api/testament/ampel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) setErgebnis((await r.json()) as AmpelErgebnis);
      else setMeldung(abrufMeldung(r.status));
    } catch {
      setMeldung(abrufMeldung(0));
    } finally {
      setLaedt(false);
    }
  };

  if (!ergebnis) {
    return (
      <Card className="mt-6" data-testid="inheritance-hints-request">
        <CardTitle className="text-base">Erste Hinweise zu deinem Erbprofil</CardTitle>
        <p className="mt-1 text-sm text-muted" data-testid="inheritance-hints-privacy">
          Für die Hinweise gehen deine Notizen zur Waṣiyya und zur Sadaqa Jariya sowie vier Ja/Nein-Angaben aus dem Erbprofil zur Auswertung an den Server. Dort werden sie nicht gespeichert.
        </p>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={abrufen} disabled={laedt}>
          Hinweise abrufen
        </Button>
        {meldung && <p role="alert" className="mt-2 text-sm text-warning" data-testid="inheritance-hints-message">{meldung}</p>}
      </Card>
    );
  }
  const config = statusConfig[ergebnis.status];
  const StatusIcon = config.icon;
  return (
    <Card className={cn("mt-6 border-2", config.bg)} data-testid="inheritance-hints">
      <CardTitle className={cn("flex items-center gap-2", config.text)}>
        <StatusIcon size={22} />
        Erste Hinweise: {ergebnis.label}
      </CardTitle>
      <p className="mt-2 text-sm text-muted">{ergebnis.hinweis}</p>
      {ergebnis.warnungen.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-danger mb-2">Warnungen</p>
          <ul className="space-y-2">
            {ergebnis.warnungen.map((w) => (
              <li key={w} className="text-sm flex items-start gap-2">
                <AlertTriangle size={16} className="text-danger shrink-0 mt-0.5" />
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}
      {ergebnis.empfehlungen.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-primary mb-2">Empfehlungen</p>
          <ul className="space-y-2">
            {ergebnis.empfehlungen.map((r) => (
              <li key={r} className="text-sm flex items-start gap-2 text-muted">
                <Info size={16} className="text-primary shrink-0 mt-0.5" />
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function ConversationPoints() {
  const profile = useAmanahStore((s) => s.inheritanceProfile);
  const sadaqaJariya = useAmanahStore((s) => s.sadaqaJariya);
  const donations = useAmanahStore((s) => s.donations);
  const points = inheritanceConversationPoints(profile, { hasSadaqaWishes: donationSummary({ sadaqaJariya, donations }).length > 0 });
  return (
    <Card className="mt-6" data-testid="inheritance-conversation-points">
      <CardTitle className="text-base">Fragen für dein Gespräch</CardTitle>
      <p className="mt-2 text-sm text-muted">{INHERITANCE_POINTS_NOTICE}</p>
      {points.length > 0 ? (
        <ul className="mt-3 list-disc pl-5 text-sm space-y-1">
          {points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">Sobald du Angaben machst, erscheinen hier passende Fragen.</p>
      )}
    </Card>
  );
}

export function TestamentErbe({ ampelFreigegeben }: { ampelFreigegeben: boolean }) {
  return (
    <ModulePage
      title="Testament & Erbe"
      description="Halte dein Erbprofil und deine Notizen für das Gespräch mit Gelehrten, Anwalt oder Notar fest. Hier entsteht kein Testament."
      section="inheritanceProfile"
      fields={inheritanceFields}
      disclaimerType="islamic"
    >
      <Card className="mt-6" data-testid="asset-overview-link">
        <CardTitle className="text-base">Vermögen, Schulden und Sadaqa Jariya</CardTitle>
        <p className="text-sm text-muted mb-3">
          Diese Angaben stehen jeweils an einem Ort und werden hier nur angezeigt. Die Vermögensübersicht ist eine Bestandsaufnahme mit einfachem Ausdruck, kein Testament.
        </p>
        <div className="space-y-3">
          <ProfileAssetHints />
          <AssetsReference />
          <ObligationsReference />
          <DonationsReference />
          <CentralLegacyTexts sections={["inheritanceProfile"]} testId="profile-central-legacy" />
        </div>
        <Link href="/dashboard/vermoegen" className="mt-3 inline-block text-sm text-primary font-semibold hover:underline">
          Zur Vermögensübersicht
        </Link>
      </Card>
      <ConversationPoints />
      {ampelFreigegeben && <InheritanceHints />}
      <Card className="mt-6">
        <CardTitle className="text-base">Testament vorbereiten</CardTitle>
        <p className="text-sm text-muted">
          Strukturierte Vorbereitung für das Gespräch mit Anwalt oder Notar – wird nach rechtlicher Prüfung freigeschaltet.
        </p>
        <Link href="/dashboard/testament/vorbereitung" className="text-sm text-primary font-semibold hover:underline">
          Zur Vorbereitung
        </Link>
      </Card>
      <RelatedKnowledge
        topics={[
          { area: "faraid", subtopicId: "erbanteile" },
          { area: "faraid", subtopicId: "wasiyya-drittel" },
          { area: "islam-und-recht", subtopicId: "erbrecht-vergleich" },
        ]}
      />
    </ModulePage>
  );
}
