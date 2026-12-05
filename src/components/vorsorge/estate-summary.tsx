"use client";

import Link from "next/link";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { debtTypeLabels } from "@/lib/vorsorge/labels";
import { ASSET_GROUPS, assetCountsByKind, assetKindLabel, debtTitle, donationSummary, legacyDebtTexts, legacyDonationTexts, openObligations, receivables } from "@/lib/vorsorge/estate";
import { LegacyEntries } from "@/components/vorsorge/legacy-entries";
import { janazahNotifyRows } from "@/lib/vorsorge/janazah-wishes";

type LegacySection = "janazahWishes" | "barzakhPlan" | "inheritanceProfile";

/** Read-only: open debts, Amanah and obligations from the central list (D-14), with a link to edit. */
export function ObligationsReference({ title = "Schulden und Amanah", testId = "obligations-reference" }: { title?: string; testId?: string }) {
  const debts = useAmanahStore((s) => s.debtsAmanah);
  const open = openObligations({ debtsAmanah: debts });
  return (
    <section className="rounded-xl border border-border p-4" data-testid={testId}>
      <h3 className="font-semibold text-sm">{title}</h3>
      {open.length ? (
        <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
          {open.map((d) => (
            <li key={d.id}>
              {debtTypeLabels[d.type] ?? "Eintrag"}: {debtTitle(d)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Noch keine offenen Einträge.</p>
      )}
      <p className="mt-2 text-sm">
        Eingetragen wird nur an einem Ort:{" "}
        <Link href="/dashboard/schulden-amanah" className="underline text-primary">
          Schulden &amp; Amanah
        </Link>
        .
      </p>
    </section>
  );
}

/** Read-only: donation wishes from the page "Sadaqa Jariya" (D-16), with a link to edit. */
export function DonationsReference({ testId = "donations-reference" }: { testId?: string }) {
  const sadaqaJariya = useAmanahStore((s) => s.sadaqaJariya);
  const donations = useAmanahStore((s) => s.donations);
  const familyMembers = useAmanahStore((s) => s.familyMembers);
  const lines = donationSummary({ sadaqaJariya, donations, familyMembers });
  return (
    <section className="rounded-xl border border-border p-4" data-testid={testId}>
      <h3 className="font-semibold text-sm">Spendenwünsche (Sadaqa Jariya)</h3>
      {lines.length ? (
        <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Noch keine Spendenwünsche eingetragen.</p>
      )}
      <p className="mt-2 text-sm">
        Eingetragen wird an einem Ort:{" "}
        <Link href="/dashboard/sadaqa-jariya" className="underline text-primary">
          Sadaqa Jariya
        </Link>
        .
      </p>
    </section>
  );
}

/** Read-only: what the asset overview holds, by kind (D-13), with a link to edit. */
export function AssetsReference({ testId = "assets-reference" }: { testId?: string }) {
  const assets = useAmanahStore((s) => s.assets);
  const debts = useAmanahStore((s) => s.debtsAmanah);
  const counts = assetCountsByKind(assets);
  const kinds = ASSET_GROUPS.flatMap((g) => g.kinds).filter((k) => counts[k]);
  const claims = receivables({ assets, debtsAmanah: debts });
  return (
    <section className="rounded-xl border border-border p-4" data-testid={testId}>
      <h3 className="font-semibold text-sm">Vermögen (aus der Vermögensübersicht)</h3>
      {kinds.length ? (
        <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
          {kinds.map((k) => (
            <li key={k}>
              {assetKindLabel(k)}: {counts[k]}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Noch keine Vermögenswerte eingetragen.</p>
      )}
      {claims.some((c) => c.from === "debtsAmanah") && <p className="mt-1 text-xs text-muted">Forderungen aus früheren Einträgen stehen noch bei „Schulden &amp; Amanah“.</p>}
      <p className="mt-2 text-sm">
        <Link href="/dashboard/vermoegen" className="underline text-primary">
          Zur Vermögensübersicht
        </Link>{" "}
        (kostenlos)
      </p>
    </section>
  );
}

/**
 * Old free texts on debts and donations of one area (D-14, D-16): shown as "Früher eingetragen"
 * with the place where the topic lives now; deleted only on purpose.
 */
export function CentralLegacyTexts({ sections, testId = "central-legacy" }: { sections: readonly LegacySection[]; testId?: string }) {
  const store = useAmanahStore();
  const data = store as unknown as AmanahOrdnerData;
  const items = [
    ...legacyDebtTexts(data, sections).map((e) => ({ id: `${e.section}.${e.key}`, label: e.label, value: e.value, movedTo: { label: "Schulden & Amanah", href: "/dashboard/schulden-amanah" } })),
    ...legacyDonationTexts(data, sections).map((e) => ({ id: `${e.section}.${e.key}`, label: e.label, value: e.value, movedTo: { label: "Sadaqa Jariya", href: "/dashboard/sadaqa-jariya" } })),
  ];
  return (
    <LegacyEntries
      items={items}
      testId={testId}
      intro="Diese Hinweise stammen aus der ersten Fassung. Sie bleiben erhalten und erscheinen weiter im Ausdruck, bis du sie löschst. Neue Einträge machst du an dem Ort, der darunter steht."
      onDelete={(id) => {
        const [section, key] = id.split(".") as [LegacySection, string];
        const current = useAmanahStore.getState()[section];
        store.updateField(section, { ...current, [key]: "" } as never);
      }}
    />
  );
}

/** Fable N9 / D-08: who should be informed, read from the Janazah wishes (one place), with a link. */
export function NotifyReference({ testId = "notify-reference" }: { testId?: string }) {
  const store = useAmanahStore();
  const rows = janazahNotifyRows({ janazahWishes: store.janazahWishes, familyMembers: store.familyMembers }).filter((r): r is [string, string] => r[1] !== null);
  return (
    <section className="rounded-xl border border-border p-4" data-testid={testId}>
      <h3 className="font-semibold text-sm">Wer informiert werden soll</h3>
      {rows.length ? (
        <dl className="mt-2 text-sm space-y-1">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="inline font-medium">{label}: </dt>
              <dd className="inline">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-1 text-sm text-muted">Noch niemand ausgewählt.</p>
      )}
      <p className="mt-2 text-sm">
        Eingetragen wird an einem Ort:{" "}
        <Link href="/dashboard/janazah?schritt=1" className="underline text-primary">
          Janazah-Wünsche, Benachrichtigung
        </Link>
        .
      </p>
    </section>
  );
}

/** Fable N9: an old free text of one field, shown as "Früher eingetragen" with the place it belongs to now. */
export function SingleLegacyText({ section, field, label, movedTo, testId }: { section: "barzakhPlan" | "sadaqaJariya"; field: string; label: string; movedTo: { label: string; href: string }; testId: string }) {
  const store = useAmanahStore();
  const value = String((store[section] as unknown as Record<string, unknown>)[field] ?? "").trim();
  if (!value) return null;
  return (
    <LegacyEntries
      items={[{ id: `${section}.${field}`, label, value, movedTo }]}
      testId={testId}
      // Fable N16: this area is not printed, so the note does not promise a printout.
      intro="Dieser Hinweis stammt aus der ersten Fassung. Er bleibt hier erhalten, bis du ihn löschst. Neu eingetragen wird an dem Ort, der darunter steht."
      onDelete={() => store.updateField(section, { ...useAmanahStore.getState()[section], [field]: "" } as never)}
    />
  );
}
