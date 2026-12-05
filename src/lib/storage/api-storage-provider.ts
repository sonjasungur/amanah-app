import { normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { hasAuthSession } from "@/lib/auth/api-auth-provider";
import { findingLabel } from "@/lib/validation/secret-scan";
import type { SecretArt } from "@/lib/validation/secret-guard";
import { adoptFolderBase, confirmFolderWrite, readFolderBase, startFolderWrite } from "./folder-base";
import {
  FOLDER_CONFLICT_CODE,
  FOLDER_HEADERS,
  FOLDER_UNREADABLE_CODE,
  FolderUnreadableError,
  NO_FOLDER_REVISION,
  SaveFailedError,
  type FolderHeadInfo,
  type FolderWriteScope,
  type SaveResult,
  type StorageProvider,
} from "./types";

async function throwIfFolderUnreadable(res: Response): Promise<void> {
  if (res.status !== 503) return;
  const { code, error } = (await res.clone().json().catch(() => ({}))) as { code?: string; error?: string };
  if (code === FOLDER_UNREADABLE_CODE) throw new FolderUnreadableError(error);
}

export class ApiStorageProvider implements StorageProvider {
  private writeScope: FolderWriteScope = "full";
  private head: FolderHeadInfo | null = null;

  lastWriteScope(): FolderWriteScope {
    return this.writeScope;
  }

  /** The caller decides whether the working copy takes this revision over (store-sync.ts). */
  lastHead(): FolderHeadInfo | null {
    return this.head;
  }

  /** Headers of one write: what it is based on, own unanswered writes, its own name. */
  private writeHeaders(): { headers: Record<string, string>; writeId: string } {
    const { base, own, writeId } = startFolderWrite();
    const headers: Record<string, string> = { "Content-Type": "application/json", [FOLDER_HEADERS.write]: writeId };
    if (base) headers[FOLDER_HEADERS.base] = base;
    if (own.length) headers[FOLDER_HEADERS.own] = own.join(",");
    return { headers, writeId };
  }

  /** Nothing was written. A newer own write (sent while leaving) is no conflict: send the current state again. */
  private async refusedAsOutdated(res: Response): Promise<SaveFailedError> {
    const body = (await res.json().catch(() => ({}))) as { code?: string; revision?: string; writeId?: string | null };
    const current = readFolderBase();
    if (body.code === FOLDER_CONFLICT_CODE && body.revision) {
      // The account already stands where a later write of this tab was confirmed: this one was overtaken.
      if (current?.base === body.revision) return new SaveFailedError("superseded");
      if (body.writeId && current?.own.includes(body.writeId)) {
        confirmFolderWrite(body.writeId, body.revision);
        return new SaveFailedError("superseded");
      }
    }
    return new SaveFailedError("conflict");
  }

  private async confirm(res: Response, writeId: string): Promise<SaveResult> {
    const { notStored, nearLimit, revision } = (await res.json().catch(() => ({}))) as SaveResult & { revision?: string };
    if (revision) confirmFolderWrite(writeId, revision);
    return { notStored: Array.isArray(notStored) ? notStored : [], nearLimit: nearLimit === true };
  }

  private getHeaders(): HeadersInit {
    if (!hasAuthSession()) throw new Error("Nicht angemeldet — Server-Speicherung erfordert Anmeldung.");
    return { "Content-Type": "application/json" };
  }

  async load(): Promise<AmanahOrdnerData | null> {
    // A read that never ends would keep the forms away for good; after a minute it counts as failed.
    const res = await fetch("/api/amanah", { headers: this.getHeaders(), signal: AbortSignal.timeout(60_000) });
    // A refused read (401 too) is a failure: taken as an empty folder, a later save would replace the account.
    await throwIfFolderUnreadable(res);
    if (!res.ok) throw new Error("Laden vom Server fehlgeschlagen.");
    const body = await res.json();
    this.writeScope = body.writeScope === "free_sections" ? "free_sections" : "full";
    // A server without revisions (rolled back image) names none: then there is nothing to compare.
    this.head = typeof body.revision === "string" ? { revision: body.revision, writeId: typeof body.writeId === "string" ? body.writeId : null } : null;
    return normalizeData(body.data ?? {});
  }

  async save(data: AmanahOrdnerData): Promise<SaveResult> {
    this.getHeaders(); // throws without a session
    // Nothing leaves an offline browser: such an attempt needs no name that would crowd out one that did.
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new SaveFailedError("offline");
    const { headers, writeId } = this.writeHeaders();
    let res: Response;
    try {
      res = await fetch("/api/amanah", { method: "PUT", headers, body: JSON.stringify(data) });
    } catch {
      throw new SaveFailedError("offline");
    }
    await throwIfFolderUnreadable(res);
    if (res.status === 409) throw await this.refusedAsOutdated(res);
    if (res.status === 413 || res.status === 422) {
      const { error, findings } = (await res.json().catch(() => ({}))) as { error?: string; findings?: { path?: unknown; art?: unknown }[] };
      // Fable S4: name the refused fields and the kind (never a value), so the person finds them.
      const named = (Array.isArray(findings) ? findings : [])
        .filter((f): f is { path: string; art?: SecretArt } => typeof f?.path === "string")
        .map((f) => ({ path: f.path, art: typeof f.art === "string" ? (f.art as SecretArt) : undefined }));
      const where = named.length ? ` Betroffen: ${[...new Set(named.map(findingLabel))].slice(0, 6).join("; ")}.` : "";
      const base = error ?? "Die Daten sind zu groß zum Speichern.";
      const keep = /bleib/.test(base) ? "" : " Deine Eingaben bleiben in diesem Tab erhalten.";
      throw new SaveFailedError("rejected", `${base}${where}${keep}`, named);
    }
    if (res.status === 401) throw new SaveFailedError("session");
    if (res.status === 403) {
      const { code, error } = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
      if (code === "consent_required") throw new SaveFailedError("consent");
      throw new SaveFailedError("rejected", error ? `${error} Deine Eingaben bleiben in diesem Tab erhalten.` : undefined);
    }
    if (!res.ok) throw new SaveFailedError(res.status >= 500 ? "server" : "rejected");
    return this.confirm(res, writeId);
  }

  /**
   * While a page goes away, browsers only finish small requests sent with keepalive. The page may also
   * stay (hidden tab): then the answer says whether the account took it. Null: no answer.
   */
  async saveWhileLeaving(body: string): Promise<SaveResult | SaveFailedError | null> {
    this.getHeaders();
    if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
    const { headers, writeId } = this.writeHeaders();
    try {
      const res = await fetch("/api/amanah", { method: "PUT", headers, body, keepalive: true });
      if (res.status === 409) return await this.refusedAsOutdated(res);
      return res.ok ? await this.confirm(res, writeId) : null;
    } catch {
      return null;
    }
  }

  async clear(): Promise<void> {
    const res = await fetch("/api/amanah", {
      method: "DELETE",
      headers: this.getHeaders(),
    });
    await throwIfFolderUnreadable(res);
    if (!res.ok) throw new Error("Löschen der Server-Daten fehlgeschlagen.");
    adoptFolderBase(NO_FOLDER_REVISION);
  }
}

export const apiStorageProvider = new ApiStorageProvider();
