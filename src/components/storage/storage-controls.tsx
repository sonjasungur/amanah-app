"use client";

import { useAmanahStore, resetAmanahStore } from "@/lib/store/use-amanah-store";
import { useActiveStorageLabel } from "@/lib/storage/use-storage-label";
import { exportToJson, exportEmergencyFolder, importFromJson } from "@/lib/storage/amanah-storage";
import { pickDataFields } from "@/lib/store/store-utils";
import {
  openReadableEmergencyExport,
  downloadReadableEmergencyMarkdown,
} from "@/lib/export/readable-emergency-export";
import Link from "next/link";
import { Button, linkButtonClassName } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/context";
import { useRef, useState } from "react";
import { importOwnData, useAccountFolderPending } from "@/lib/storage/store-sync";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { findingLabel, nonDateFindings, sicherFindings, withEmptied, withoutMarked, type SecretPathFinding } from "@/lib/validation/secret-scan";
import { Trash2, Download, Upload, FlaskConical, Heart, FileText, Printer } from "lucide-react";

export function StorageControls() {
  const store = useAmanahStore();
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  // Fable S4: an import with texts that look like a PIN, IBAN or password waits for the person's choice.
  // Fable N32: date fields with an old value that is no date ("ca. 1950") are listed too.
  const [pendingImport, setPendingImport] = useState<{ data: AmanahOrdnerData; warnings: string[]; findings: SecretPathFinding[]; dates: { path: string }[] } | null>(null);
  const storageLabel = useActiveStorageLabel();
  const isApiStorage = storageLabel === "api";
  const folderPending = useAccountFolderPending();
  // Import, export and clearing would act on a folder that is not known right now.
  if (store.folderProblem || folderPending) return null;

  const handleClearLocal = async () => {
    if (confirm(t("storage.clearConfirm"))) {
      await resetAmanahStore();
    }
  };

  const handleExport = () => {
    exportToJson(pickDataFields(store));
  };

  const handleEmergencyExport = () => {
    exportEmergencyFolder(pickDataFields(store));
  };

  const handleReadableExport = () => {
    openReadableEmergencyExport(pickDataFields(store));
  };

  const handleMarkdownExport = () => {
    downloadReadableEmergencyMarkdown(pickDataFields(store));
  };

  const handleLoadDemo = () => {
    if (
      confirm(
        t("storage.demoConfirm") +
          "\n\n" +
          t("storage.demoWarning")
      )
    ) {
      store.loadDemoData();
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const result = await importFromJson(file);
    if (result.success && result.data) {
      if (!confirm(t("storage.importConfirm"))) {
        if (fileRef.current) fileRef.current.value = "";
        return;
      }
      const findings = sicherFindings(result.data as unknown as Record<string, unknown>);
      const dates = nonDateFindings(result.data as unknown as Record<string, unknown>);
      if (findings.length || dates.length) setPendingImport({ data: result.data, warnings: result.warnings ?? [], findings, dates });
      else finishImport(result.data, result.warnings ?? []);
    } else {
      alert(t("storage.importFailed") + (result.errors?.join(", ") ?? ""));
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const finishImport = async (data: AmanahOrdnerData, warnings: string[]) => {
    setPendingImport(null);
    const outcome = await importOwnData(data);
    const warningMsg = warnings.length ? "\n\n" + warnings.join("\n") : "";
    const message = { saved: "storage.importSuccess", partial: "storage.importPartial", unsaved: "storage.importNotSaved" }[outcome];
    alert(t(message) + warningMsg);
  };

  // Export and backup in one place. Deleting account data has its own card in the settings; demo
  // data and resetting the browser copy exist only in the local demo mode.
  return (
    <div className="space-y-4" id="export-sicherung" data-testid="storage-controls">
      <p className="text-xs text-muted">{t("export.keepSafe")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={handleReadableExport} data-testid="export-readable">
          <FileText size={14} className="mr-1" /> {t("export.readableBtn")}
        </Button>
        <Button size="sm" variant="outline" onClick={handleExport} data-testid="export-backup">
          <Download size={14} className="mr-1" /> {t("storage.export")}
        </Button>
      </div>
      <details className="text-sm" data-testid="export-more">
        <summary className="cursor-pointer text-primary hover:underline w-fit">{t("storage.moreFormats")}</summary>
        <div className="flex flex-wrap gap-2 mt-3">
          <Button size="sm" variant="outline" onClick={handleEmergencyExport}>
            <Heart size={14} className="mr-1" /> {t("storage.emergencyExport")}
          </Button>
          <Button size="sm" variant="outline" onClick={handleMarkdownExport}>
            {t("export.markdownBtn")}
          </Button>
          <Link href="/dashboard/pdf" className={linkButtonClassName({ size: "sm", variant: "outline" })}>
            <Printer size={14} className="mr-1" /> {t("storage.printPdf")}
          </Link>
        </div>
      </details>
      <div className="border-t border-border/60 pt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
          <Upload size={14} className="mr-1" /> {t("storage.import")}
        </Button>
        {!isApiStorage && (
          <>
            <Button size="sm" variant="ghost" onClick={handleLoadDemo}>
              <FlaskConical size={14} className="mr-1" /> {t("storage.loadDemo")}
            </Button>
            <Button size="sm" variant="danger" onClick={handleClearLocal}>
              <Trash2 size={14} className="mr-1" /> {t("storage.resetLocal")}
            </Button>
          </>
        )}
        <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
      </div>
      {pendingImport && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm space-y-2" role="alert" data-testid="import-secret-findings">
          {pendingImport.findings.length > 0 && (
            <>
              <p className="font-semibold text-destructive">Die Sicherung enthält Texte, die wie eine Nummer oder ein Code aussehen:</p>
              <ul className="list-disc pl-5">
                {[...new Set(pendingImport.findings.map(findingLabel))].map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              <p>Wasiyya speichert keine PINs, IBANs oder Passwörter. Du kannst die Sicherung ohne die markierten Teile übernehmen; sie werden durch „[entfernt]“ ersetzt.</p>
            </>
          )}
          {pendingImport.dates.length > 0 && (
            <div data-testid="import-date-findings">
              <p className="font-semibold">Diese Datumsfelder enthalten kein vollständiges Datum (ältere Einträge):</p>
              <ul className="list-disc pl-5">
                {[...new Set(pendingImport.dates.map((d) => findingLabel(d)))].map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
              <p>Sie können so übernommen werden. „Ohne markierte Teile“ leert diese Felder.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => finishImport(withEmptied(withoutMarked(pendingImport.data, pendingImport.findings), pendingImport.dates), pendingImport.warnings)}
              data-testid="import-without-marked"
            >
              Ohne markierte Teile übernehmen
            </Button>
            {pendingImport.findings.length === 0 && (
              <Button size="sm" variant="outline" onClick={() => finishImport(pendingImport.data, pendingImport.warnings)} data-testid="import-as-is">
                Unverändert übernehmen
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setPendingImport(null)} data-testid="import-cancel">
              Abbrechen
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
