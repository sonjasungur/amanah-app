import { normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { hasAuthSession } from "@/lib/auth/api-auth-provider";
import { findingLabel } from "@/lib/validation/secret-scan";
import type { SecretArt } from "@/lib/validation/secret-guard";
import { FOLDER_UNREADABLE_CODE, FolderUnreadableError, SaveFailedError, type FolderWriteScope, type SaveResult, type StorageProvider } from "./types";

async function throwIfFolderUnreadable(res: Response): Promise<void> {
  if (res.status !== 503) return;
  const { code, error } = (await res.clone().json().catch(() => ({}))) as { code?: string; error?: string };
  if (code === FOLDER_UNREADABLE_CODE) throw new FolderUnreadableError(error);
}

export class ApiStorageProvider implements StorageProvider {
  private writeScope: FolderWriteScope = "full";

  lastWriteScope(): FolderWriteScope {
    return this.writeScope;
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
    return normalizeData(body.data ?? {});
  }

  async save(data: AmanahOrdnerData): Promise<SaveResult> {
    let res: Response;
    try {
      res = await fetch("/api/amanah", {
        method: "PUT",
        headers: this.getHeaders(),
        body: JSON.stringify(data),
      });
    } catch {
      throw new SaveFailedError("offline");
    }
    await throwIfFolderUnreadable(res);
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
    const { notStored, nearLimit } = (await res.json().catch(() => ({}))) as SaveResult;
    return { notStored: Array.isArray(notStored) ? notStored : [], nearLimit: nearLimit === true };
  }

  /** While a page goes away, browsers only finish small requests sent with keepalive. */
  saveWhileLeaving(body: string): void {
    void fetch("/api/amanah", { method: "PUT", headers: this.getHeaders(), body, keepalive: true }).catch(() => undefined);
  }

  async clear(): Promise<void> {
    const res = await fetch("/api/amanah", {
      method: "DELETE",
      headers: this.getHeaders(),
    });
    await throwIfFolderUnreadable(res);
    if (!res.ok) throw new Error("Löschen der Server-Daten fehlgeschlagen.");
  }
}

export const apiStorageProvider = new ApiStorageProvider();
