import { NextResponse } from "next/server";
import { FREE_ACCOUNT_SECTIONS } from "@/lib/billing/plan-matrix";
import { crossOriginRejected, getAuthenticatedUserId, getServerRepository } from "@/lib/server/auth-utils";
import { CONSENT_REQUIRED_RESPONSE, hasActiveConsent } from "@/lib/server/consent";
import { isDataHistoryEnabled } from "@/lib/server/data-history";
import { folderWriteBlocked } from "@/lib/server/email-verification";
import { folderWriteScope } from "@/lib/server/folder-access";
import { folderUnreadableResponse } from "@/lib/server/folder-unreadable";
import { newFolderRevision } from "@/lib/server/folder-revision";
import { isSameOriginRequest } from "@/lib/server/session-cookie";
import { folderTextSet, sicherFindings } from "@/lib/validation/secret-scan";

/**
 * Only on an explicit user action: the body must say { "confirmed": true }. The current state
 * becomes a version itself, so a restore can be undone. Same write rules as saving.
 * Fable N22: a version can bring back an older text that looks like a PIN, IBAN or password (it was
 * stored before the check existed). Such texts are not taken silently: the answer names them (path
 * and kind, never the value), the page marks them and offers to remove them; outputs withhold them.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isDataHistoryEnabled()) return NextResponse.json({ error: "Nicht verfügbar." }, { status: 404 });
  if (!isSameOriginRequest(request)) return crossOriginRejected();
  const userId = await getAuthenticatedUserId(request);
  if (!userId) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { confirmed } = (await request.json().catch(() => ({}))) as { confirmed?: unknown };
  if (confirmed !== true) return NextResponse.json({ error: "Wiederherstellung nicht bestätigt." }, { status: 400 });

  const repo = getServerRepository();
  if (!(await hasActiveConsent(repo, userId, "sensitive_folder_storage"))) {
    return NextResponse.json(CONSENT_REQUIRED_RESPONSE, { status: 403 });
  }
  const blocked = await folderWriteBlocked(repo, userId);
  if (blocked) return blocked;

  const { id } = await params;
  const scope = await folderWriteScope(repo, userId);
  try {
    const before = await repo.getAmanahData(userId);
    const revision = newFolderRevision();
    const data = await repo.restoreDataVersion(userId, id, scope === "free_sections" ? FREE_ACCOUNT_SECTIONS : undefined, revision);
    if (!data) return NextResponse.json({ error: "Version nicht gefunden." }, { status: 404 });
    const secretFindings = sicherFindings(data as unknown as Record<string, unknown>, folderTextSet(before as unknown as Record<string, unknown>));
    return NextResponse.json({ data, lastSaved: data.lastSaved, revision, writeScope: scope, secretFindings });
  } catch (error) {
    return folderUnreadableResponse(error) ?? NextResponse.json({ error: "Wiederherstellung fehlgeschlagen. Es wurde nichts geändert." }, { status: 500 });
  }
}
