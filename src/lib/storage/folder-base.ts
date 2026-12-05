import { sessionUserId } from "@/lib/auth/api-auth-provider";
import { onDeviceDataWipe, readFolderBaseRaw, writeFolderBaseRaw } from "./device-data";

/**
 * What the working copy of this browser tab is based on (owner order D1): the account revision it
 * started from and the writes sent from it that no answer confirmed yet. Kept next to the working copy,
 * so that a reload still knows whether the account changed elsewhere.
 */
export interface FolderBase {
  userId: string;
  base: string;
  /** Names of own writes without a confirmed answer; one of them may already be the stored revision. */
  own: string[];
}

const MAX_OWN = 100;

/** What the running page knows; it counts when the browser storage could not be written. */
let inMemory: FolderBase | null = null;
let storageBehind = false;

onDeviceDataWipe(() => {
  inMemory = null;
  storageBehind = false;
});

export function readFolderBase(): FolderBase | null {
  const userId = sessionUserId();
  if (!userId) return null;
  let stored: FolderBase | null = null;
  try {
    const raw = readFolderBaseRaw();
    stored = raw ? (JSON.parse(raw) as FolderBase) : null;
  } catch {
    stored = null;
  }
  const record = storageBehind ? inMemory : (stored ?? inMemory);
  return record && record.userId === userId && typeof record.base === "string" && Array.isArray(record.own) ? record : null;
}

function write(record: FolderBase | null): void {
  inMemory = record;
  const raw = record ? JSON.stringify(record) : null;
  writeFolderBaseRaw(raw);
  storageBehind = readFolderBaseRaw() !== raw;
}

/** The working copy now stands on this account revision. */
export function adoptFolderBase(revision: string): void {
  const userId = sessionUserId();
  if (userId) write({ userId, base: revision, own: [] });
}

/**
 * The account was read and this working copy now stands on that head. Own writes that may still be on
 * their way stay named: one of them can arrive between this read and the next write.
 */
export function rebaseFolder(head: { revision: string; writeId: string | null }): void {
  const current = readFolderBase();
  if (current && head.writeId && current.own.includes(head.writeId)) confirmFolderWrite(head.writeId, head.revision);
  else if (current?.base !== head.revision) adoptFolderBase(head.revision);
}

/** Names the next write and remembers it before it is sent. */
export function startFolderWrite(): { base: string | null; own: string[]; writeId: string } {
  const current = readFolderBase();
  const writeId = crypto.randomUUID();
  if (current) write({ ...current, own: [...current.own, writeId].slice(-MAX_OWN) });
  return { base: current?.base ?? null, own: current?.own ?? [], writeId };
}

/** The account confirmed this write: it and everything sent before it are settled. */
export function confirmFolderWrite(writeId: string, revision: string): void {
  const current = readFolderBase();
  if (!current) return;
  const at = current.own.indexOf(writeId);
  // Not listed any more: a later write was already confirmed, or the account state was taken over.
  if (at < 0) return;
  write({ ...current, base: revision, own: current.own.slice(at + 1) });
}

/** Whether the stored head is still what this working copy is based on. */
export function matchesFolderBase(head: { revision: string; writeId: string | null }): boolean {
  const current = readFolderBase();
  return Boolean(current && (current.base === head.revision || (head.writeId && current.own.includes(head.writeId))));
}
