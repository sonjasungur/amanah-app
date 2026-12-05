"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/context";
import { syncStoreWithRemoteAfterAuth, useAccountFolderPending } from "@/lib/storage/store-sync";
import { useAmanahStore } from "@/lib/store/use-amanah-store";

/**
 * Empty forms over an unread folder would look like a new start, and an entry made there would replace
 * what the account holds: they stay away until the folder is read. Settings stay reachable.
 */
export function FolderProblemGate({ children }: { children: React.ReactNode }) {
  const problem = useAmanahStore((s) => s.folderProblem);
  const pathname = usePathname();
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const pending = useAccountFolderPending();
  const inSettings = pathname === "/dashboard/einstellungen";
  if (!problem && pending && !inSettings) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted" data-testid="folder-loading" role="status">
        <Loader2 className="animate-spin mr-2" size={20} aria-hidden />
        {t("folderProblem.loading")}
      </div>
    );
  }
  if (!problem) return <>{children}</>;

  const retry = async () => {
    setChecking(true);
    await syncStoreWithRemoteAfterAuth();
    setChecking(false);
  };
  return (
    <>
      <Card className="mb-6 border-destructive/40" data-testid="folder-problem" role="alert">
        <CardTitle className="flex items-center gap-2 text-destructive">
          <AlertCircle size={18} aria-hidden />
          {t(`folderProblem.${problem}.title`)}
        </CardTitle>
        <p className="mt-2 text-sm text-foreground">{t(`folderProblem.${problem}.text`)}</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" disabled={checking} data-testid="folder-problem-retry" onClick={() => void retry()}>
          <RefreshCw size={14} className="mr-1.5" aria-hidden />
          {t(checking ? "folderProblem.checking" : "folderProblem.retry")}
        </Button>
        {!inSettings && (
          <p className="mt-3 text-xs text-muted">
            <Link href="/dashboard/einstellungen" className="underline">
              {t("folderProblem.settingsHint")}
            </Link>
          </p>
        )}
      </Card>
      {inSettings && children}
    </>
  );
}
