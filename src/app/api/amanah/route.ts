import { NextResponse } from "next/server";
import { normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import type { ServerRepository } from "@/lib/server/repository/types";
import { getAuthenticatedUserId, getServerRepository } from "@/lib/server/auth-utils";
import { CONSENT_REQUIRED_RESPONSE, hasActiveConsent } from "@/lib/server/consent";
import { folderWriteBlocked } from "@/lib/server/email-verification";
import { folderUnreadableResponse } from "@/lib/server/folder-unreadable";
import { folderClaim, folderConflictResponse, newFolderRevision, type FolderWriteClaim } from "@/lib/server/folder-revision";
import { secretWriteRejected } from "@/lib/server/secret-write-check";
import {
  folderSizeRejected,
  folderWriteScope,
  freeSectionsOf,
  isNearFolderLimit,
  jsonBytes,
  MAX_ASSETS,
  MAX_FOLDER_BODY_BYTES,
  notStoredSections,
  readFolderBody,
  tooManyAssets,
} from "@/lib/server/folder-access";

/** The client sends the whole folder: store what is free, leave the rest untouched and say what was not stored. */
async function writeFreeSections(repo: ServerRepository, userId: string, body: Partial<AmanahOrdnerData>, claim: FolderWriteClaim) {
  const existing = await repo.getAmanahData(userId);
  const free = freeSectionsOf(body, existing);
  // Only what would really be stored counts, not what stays in the browser.
  const storedBytes = jsonBytes({ ...existing, ...free });
  const rejected = tooManyAssets(free.assets, existing) ?? folderSizeRejected(storedBytes, jsonBytes(existing));
  if (rejected) return rejected;
  // Owner order 01.12.2026: no new secret in a text. After the size checks, only what is really stored (Fable S1, N25).
  const secret = await secretWriteRejected(free, async () => existing);
  if (secret) return secret;
  const notStored = notStoredSections(existing, body);
  const next = newFolderRevision();
  const saved = await repo.patchAmanahData(userId, free, { ...claim, next });
  return NextResponse.json({ data: saved, lastSaved: saved.lastSaved, revision: next, notStored, nearLimit: isNearFolderLimit(storedBytes) });
}

/** Limits for a full write. The stored folder is read only when they could apply. */
async function fullWriteRejected(repo: ServerRepository, userId: string, body: Partial<AmanahOrdnerData>, storedBytes: number) {
  const mayExceed = storedBytes > MAX_FOLDER_BODY_BYTES || (Array.isArray(body.assets) && body.assets.length > MAX_ASSETS);
  if (!mayExceed) return null;
  const existing = await repo.getAmanahData(userId);
  return tooManyAssets(body.assets, existing) ?? folderSizeRejected(storedBytes, jsonBytes(existing));
}

export async function GET(request: Request) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  try {
    const repo = getServerRepository();
    const { data, head } = await repo.getAmanahFolder(userId);
    return NextResponse.json({ data: data ?? normalizeData({}), revision: head.revision, writeId: head.writeId, writeScope: await folderWriteScope(repo, userId) });
  } catch (error) {
    return folderUnreadableResponse(error) ?? NextResponse.json({ error: "Laden fehlgeschlagen." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  try {
    const repo = getServerRepository();
    if (!(await hasActiveConsent(repo, userId, "sensitive_folder_storage"))) {
      return NextResponse.json(CONSENT_REQUIRED_RESPONSE, { status: 403 });
    }
    const blocked = await folderWriteBlocked(repo, userId);
    if (blocked) return blocked;
    const read = await readFolderBody(request);
    if ("response" in read) return read.response;
    if ((await folderWriteScope(repo, userId)) === "free_sections") return await writeFreeSections(repo, userId, read.body, folderClaim(request));
    const rejected = await fullWriteRejected(repo, userId, read.body, read.bytes);
    if (rejected) return rejected;
    // Owner order 01.12.2026: no new secret in a text. Checked after the size checks (Fable S1); the
    // stored folder is read only when a text needs the comparison (old entries stay allowed).
    const secret = await secretWriteRejected(read.body, () => repo.getAmanahData(userId));
    if (secret) return secret;
    const next = newFolderRevision();
    const saved = await repo.saveAmanahData(userId, read.body as AmanahOrdnerData, { ...folderClaim(request), next });
    return NextResponse.json({ data: saved, lastSaved: saved.lastSaved, revision: next, notStored: [], nearLimit: isNearFolderLimit(read.bytes) });
  } catch (error) {
    return folderConflictResponse(error) ?? folderUnreadableResponse(error) ?? NextResponse.json({ error: "Speichern fehlgeschlagen." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  try {
    const repo = getServerRepository();
    if (!(await hasActiveConsent(repo, userId, "sensitive_folder_storage"))) {
      return NextResponse.json(CONSENT_REQUIRED_RESPONSE, { status: 403 });
    }
    const blocked = await folderWriteBlocked(repo, userId);
    if (blocked) return blocked;
    const read = await readFolderBody(request);
    if ("response" in read) return read.response;
    if ((await folderWriteScope(repo, userId)) === "free_sections") return await writeFreeSections(repo, userId, read.body, folderClaim(request));
    const merged = read.bytes > MAX_FOLDER_BODY_BYTES ? { ...(await repo.getAmanahData(userId)), ...read.body } : read.body;
    const rejected = await fullWriteRejected(repo, userId, read.body, jsonBytes(merged));
    if (rejected) return rejected;
    const secret = await secretWriteRejected(read.body, () => repo.getAmanahData(userId));
    if (secret) return secret;
    const next = newFolderRevision();
    const saved = await repo.patchAmanahData(userId, read.body, { ...folderClaim(request), next });
    return NextResponse.json({ data: saved, lastSaved: saved.lastSaved, revision: next, notStored: [] });
  } catch (error) {
    return folderConflictResponse(error) ?? folderUnreadableResponse(error) ?? NextResponse.json({ error: "Aktualisieren fehlgeschlagen." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  try {
    const repo = getServerRepository();
    // "Clear my folder" must not empty what a key problem merely hides. Withdrawing consent and
    // deleting the account remain possible: those are explicit requests to erase the data.
    await repo.assertFolderReadable(userId);
    await repo.deleteAmanahData(userId);
    return NextResponse.json({
      success: true,
      message: "Vorsorgedaten gelöscht. Dein Benutzerkonto bleibt bestehen.",
    });
  } catch (error) {
    return folderUnreadableResponse(error) ?? NextResponse.json({ error: "Löschen fehlgeschlagen." }, { status: 500 });
  }
}
