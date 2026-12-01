"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface BillingStatus {
  enforced: boolean;
  entitlements: string[];
  plusAccess?: { allowed: boolean };
  plusAccessByFeature?: Record<string, { allowed: boolean }>;
}

async function fetchBillingStatus(): Promise<BillingStatus> {
  try {
    const res = await fetch("/api/billing/status");
    if (!res.ok) return { enforced: false, entitlements: [] };
    const body = (await res.json()) as Partial<BillingStatus>;
    return { ...body, enforced: body.enforced === true, entitlements: body.entitlements ?? [] };
  } catch {
    return { enforced: false, entitlements: [] };
  }
}

/**
 * Shows `children` unless billing is enforced and the user has no Plus access.
 * Enforcement is off by default (AMANAH_BILLING_ENFORCE), so nothing is locked today;
 * accounts from before the Plus launch keep access (plus-access.ts).
 * Never used for knowledge content.
 */
export function PlusGate({ feature, children }: { feature: string; children: React.ReactNode }) {
  const [status, setStatus] = useState<BillingStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchBillingStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const allowed = status?.plusAccessByFeature?.[feature]?.allowed ?? status?.plusAccess?.allowed;
  if (!status || !status.enforced || allowed || status.entitlements.includes("vorsorge_plus")) return children;
  return (
    <div className="rounded-xl border border-border bg-accent-soft p-4 text-sm" data-testid={`plus-gate-${feature}`}>
      {/* Fable 6-M2: no price and no old package name here; prices are named before packages can be booked. */}
      <p className="font-semibold mb-1">Dieser Bereich gehört zu einem Wasiyya-Paket</p>
      <p className="text-muted mb-2">Alle kostenlosen Bereiche, dein Datenexport und das Löschen bleiben immer nutzbar.</p>
      <Link href="/dashboard/einstellungen" className="text-primary font-semibold hover:underline">Paket ansehen</Link>
    </div>
  );
}
