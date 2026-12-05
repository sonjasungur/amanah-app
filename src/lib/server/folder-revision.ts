import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { FOLDER_CONFLICT_CODE, FOLDER_HEADERS, NO_FOLDER_REVISION } from "@/lib/storage/types";

/**
 * Optimistic concurrency of the account folder (owner order D1). The check runs inside the same
 * serialised section as the write (Postgres: transaction under the account's advisory lock).
 */
export interface FolderHead {
  /** NO_FOLDER_REVISION while the account holds no folder. */
  revision: string;
  /** The client request that wrote this revision, if it named itself. */
  writeId: string | null;
}

export const NO_FOLDER: FolderHead = { revision: NO_FOLDER_REVISION, writeId: null };

/** What a client write claims: the revision it is based on, its own unanswered writes, its own name. */
export interface FolderWriteClaim {
  base: string;
  own: readonly string[];
  writeId: string | null;
}

export class FolderConflictError extends Error {
  constructor(public readonly head: FolderHead) {
    super("folder_conflict");
    this.name = "FolderConflictError";
  }
}

export const newFolderRevision = () => randomUUID();

/** Throws unless the stored head is the one the writer knows (or one of its own unanswered writes). */
export function assertFolderCurrent(head: FolderHead, claim: FolderWriteClaim): void {
  if (head.revision === claim.base) return;
  if (head.writeId && claim.own.includes(head.writeId)) return;
  throw new FolderConflictError(head);
}

const ID = /^[A-Za-z0-9-]{1,64}$/;
const MAX_OWN = 100;

/**
 * A request without a base claims that the account holds nothing: it can create a folder, but never
 * replace one (a page from before this check, or a client that never read the folder).
 */
export function folderClaim(request: Request): FolderWriteClaim {
  const read = (name: string) => {
    const value = request.headers.get(name)?.trim() ?? "";
    return ID.test(value) ? value : null;
  };
  const own = (request.headers.get(FOLDER_HEADERS.own) ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter((v) => ID.test(v))
    .slice(-MAX_OWN);
  return { base: read(FOLDER_HEADERS.base) ?? NO_FOLDER_REVISION, own, writeId: read(FOLDER_HEADERS.write) };
}

export const FOLDER_CONFLICT_MESSAGE =
  "Dein Ordner wurde inzwischen an anderer Stelle geändert. Es wurde nichts überschrieben.";

export function folderConflictResponse(error: unknown): NextResponse | null {
  if (!(error instanceof FolderConflictError)) return null;
  return NextResponse.json(
    { error: FOLDER_CONFLICT_MESSAGE, code: FOLDER_CONFLICT_CODE, revision: error.head.revision, writeId: error.head.writeId },
    { status: 409 },
  );
}
