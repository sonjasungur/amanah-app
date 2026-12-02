"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { isSecretLike } from "@/lib/validation/secret-like";
import { Button } from "@/components/ui/button";

export interface LegacyItem {
  /** Unique within the list, e.g. "janazahWishes.ghusl". */
  id: string;
  label: string;
  value: string;
  movedTo?: { label: string; href: string };
}

/**
 * Old free texts of the first version: read only, printed until deleted on purpose. Nothing is
 * removed automatically (Datenlandkarte M2). Same behaviour as the power-of-attorney page.
 */
export function LegacyEntries({
  items,
  onDelete,
  testId,
  intro = "Diese Angaben stammen aus der ersten Fassung. Sie bleiben erhalten und erscheinen weiter im Ausdruck, bis du sie löschst. Übertrage, was noch gilt, in die Auswahl oben oder in „Zusätzliche Hinweise“.",
}: {
  items: LegacyItem[];
  onDelete: (id: string) => void;
  testId?: string;
  intro?: string;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!items.length) return null;
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-4" data-testid={testId} aria-label="Früher eingetragen">
      <h3 className="font-semibold text-base">Früher eingetragen</h3>
      <p className="text-sm text-muted mb-3">{intro}</p>
      <ul className="space-y-3">
        {items.map((e) => (
          <li key={e.id} className="rounded-xl border border-border bg-sand/40 p-3 text-sm" data-testid={testId ? `${testId}-${e.id}` : undefined}>
            <p className="font-medium">{e.label}</p>
            <p className="whitespace-pre-line mt-1 break-words">{e.value}</p>
            {e.movedTo && (
              <p className="text-xs text-muted mt-1">
                Gehört jetzt zu:{" "}
                <Link href={e.movedTo.href} className="underline text-primary">
                  {e.movedTo.label}
                </Link>
              </p>
            )}
            {isSecretLike(e.value) && (
              <p className="mt-1 flex items-start gap-2 text-danger" role="alert">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> Sieht nach Zugangsdaten oder einer Nummer aus. Bitte löschen; es wird nicht
                gedruckt.
              </p>
            )}
            {confirm === e.id ? (
              <div className="mt-2 flex flex-wrap items-center gap-2" role="alertdialog" aria-label="Alten Eintrag löschen?">
                <span>Diesen alten Eintrag löschen?</span>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    onDelete(e.id);
                    setConfirm(null);
                  }}
                >
                  Löschen
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                  Behalten
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="ghost" className="mt-1" onClick={() => setConfirm(e.id)}>
                Alten Eintrag löschen
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
