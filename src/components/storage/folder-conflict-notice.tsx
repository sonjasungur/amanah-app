"use client";

import { useState } from "react";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/context";
import { exportToJson } from "@/lib/storage/amanah-storage";
import { takeAccountState } from "@/lib/storage/store-sync";
import { pickDataFields } from "@/lib/store/store-utils";
import { useAmanahStore } from "@/lib/store/use-amanah-store";

/**
 * A save was refused because the account changed elsewhere (owner order D1). Both states exist: the
 * account's and this tab's. Nothing is replaced without the person's decision.
 */
export function FolderConflictNotice() {
  const conflict = useAmanahStore((s) => s.folderConflict);
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!conflict) return null;

  const load = async () => {
    if (!window.confirm(t("folderConflict.confirm"))) return;
    setBusy(true);
    setFailed(false);
    const ok = await takeAccountState();
    setBusy(false);
    setFailed(!ok);
  };

  return (
    <Card className="mb-6 border-destructive/40" data-testid="folder-conflict" role="alert">
      <CardTitle className="flex items-center gap-2 text-destructive">
        <AlertTriangle size={18} aria-hidden />
        {t("folderConflict.title")}
      </CardTitle>
      <p className="mt-2 text-sm text-foreground">{t("folderConflict.text")}</p>
      <p className="mt-2 text-sm text-foreground" data-testid="folder-conflict-steps">{t("folderConflict.steps")}</p>
      <p className="mt-2 text-sm font-semibold text-foreground" data-testid="folder-conflict-import-warning">{t("folderConflict.importWarning")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" data-testid="folder-conflict-download" onClick={() => exportToJson(pickDataFields(useAmanahStore.getState()))}>
          <Download size={14} className="mr-1.5" aria-hidden />
          {t("folderConflict.download")}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} data-testid="folder-conflict-load" onClick={() => void load()}>
          <RefreshCw size={14} className="mr-1.5" aria-hidden />
          {t("folderConflict.load")}
        </Button>
      </div>
      {failed && <p className="mt-2 text-sm text-destructive">{t("folderConflict.failed")}</p>}
    </Card>
  );
}
