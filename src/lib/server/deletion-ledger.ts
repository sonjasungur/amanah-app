import { createHmac, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * Deletion ledger: a backup restored later must not bring deleted accounts or folders back.
 *
 * - Lives outside the database, so restoring a backup cannot roll it back.
 * - Holds only keyed pseudonyms of account ids (HMAC with a dedicated key), times and kinds of
 *   deletion. No names, no e-mail addresses, no folder content.
 * - Every entry is authenticated and chained to the one before it. A head record in a second
 *   place and an anchor in the database reveal a cut-off or lost ledger.
 * - Four separate checks (owner order 01.12.2026): checksum/authenticity (HMAC per entry with a key
 *   outside the database and outside the ledger store), completeness (gap-free sequence and chain),
 *   freshness/rollback (signed high-water marks: the head, an optional watermark in a third place that
 *   is also copied off the server, and the signed database anchor that travels in every database
 *   backup). An older but formally valid ledger is refused as soon as any mark is newer.
 * - Kept only as long as a backup could still be restored, then removed.
 *
 * Prepared and off: only AMANAH_DELETION_LEDGER=required turns it on. Uses no project imports,
 * because scripts/deletion-ledger.mjs runs the same code without the application.
 */
export const ACTIVE_VALUE = "required";
/** Margin on top of the longest backup retention, including archive copies. */
export const RETENTION_MARGIN_DAYS = 7;
const MAX_RETENTION_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;
const LEDGER_FILE = "deletions.jsonl";
const LOCK_FILE = "RESTORE_PENDING";

export type DeletionKind = "account_deleted" | "folder_deleted" | "history_deleted" | "consent_withdrawn" | "credentials_changed";
type EntryType = DeletionKind | "genesis" | "checkpoint" | "cancelled";

export interface LedgerEntry {
  epoch: number;
  seq: number;
  at: string;
  type: EntryType;
  kid: string;
  /** Keyed pseudonym of the account id. */
  subject?: string;
  purpose?: string;
  /** history_deleted: versions up to this time. */
  upTo?: string;
  /** cancelled: seq of a deletion that did not go through. */
  cancels?: number;
  /** genesis, checkpoint: deletions before this time are not known. */
  coversFrom?: string;
  prev: string;
  mac: string;
}

export interface LedgerHead {
  epoch: number;
  seq: number;
  mac: string;
  kid: string;
  /** Last time the ledger was written or checked (heartbeat); signed with the head. */
  at?: string;
  headMac: string;
}

export interface LedgerAnchor {
  epoch: number;
  seq: number;
  /**
   * "kid.atMillis.generation.mac": signature over epoch, seq, the time the anchor was written and the value of the
   * database sequence `deletion_ledger_generation` taken for this write (binds the anchor to this database state).
   */
  mac?: string | null;
}

export interface LedgerConfig {
  dir: string;
  headPath: string;
  keys: Map<string, Buffer>;
  activeKid: string;
  retentionDays: number;
  /** Optional third high-water mark (signed like the head), on another volume and copied off the server. */
  watermarkPath?: string;
}

export type LedgerErrorCode =
  | "config_invalid"
  | "ledger_lost"
  | "ledger_tampered"
  | "ledger_truncated"
  | "head_missing"
  | "unknown_key"
  | "restore_pending"
  | "backup_not_covered"
  | "ledger_stale"
  | "watermark_missing"
  | "anchor_unsigned"
  | "anchor_missing"
  | "ledger_missing"
  | "freshness_unconfirmed"
  | "backup_time_mismatch"
  | "anchor_transplanted"
  | "clock_moved_back"
  | "external_copy_local"
  | "anchor_exists"
  | "ledger_disabled"
  | "reference_missing"
  | "reference_invalid"
  | "reference_unreachable"
  | "clock_mismatch";

/** The message is the code: it never contains pseudonyms, keys or paths. */
export class LedgerError extends Error {
  readonly code: LedgerErrorCode;
  constructor(code: LedgerErrorCode) {
    super(code);
    this.name = "LedgerError";
    this.code = code;
  }
}

export function isDeletionLedgerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AMANAH_DELETION_LEDGER === ACTIVE_VALUE;
}

export function readLedgerConfig(env: NodeJS.ProcessEnv = process.env): LedgerConfig {
  const dir = env.AMANAH_DELETION_LEDGER_DIR?.trim();
  const headPath = env.AMANAH_DELETION_LEDGER_HEAD?.trim();
  const rawKeys = env.AMANAH_DELETION_LEDGER_KEYS?.trim();
  const backupDays = Number(env.AMANAH_BACKUP_MAX_RETENTION_DAYS);
  if (!dir || !headPath || !rawKeys) throw new LedgerError("config_invalid");
  // The head only helps when it does not disappear together with the ledger.
  if (resolve(dirname(headPath)) === resolve(dir)) throw new LedgerError("config_invalid");
  // Deliberately no default: the retention has to follow from the real backup retention.
  if (!Number.isInteger(backupDays) || backupDays < 1 || backupDays + RETENTION_MARGIN_DAYS > MAX_RETENTION_DAYS) throw new LedgerError("config_invalid");

  const keys = new Map<string, Buffer>();
  for (const part of rawKeys.split(",")) {
    const [kid, b64] = part.trim().split(":");
    const key = Buffer.from(b64 ?? "", "base64");
    if (!kid || key.length !== 32) throw new LedgerError("config_invalid");
    keys.set(kid, key);
  }
  const activeKid = env.AMANAH_DELETION_LEDGER_KEY_ACTIVE?.trim() || [...keys.keys()].at(-1)!;
  if (!keys.has(activeKid)) throw new LedgerError("config_invalid");
  const watermarkPath = env.AMANAH_DELETION_LEDGER_WATERMARK?.trim() || undefined;
  // The watermark must not vanish together with the ledger or the head.
  if (watermarkPath && [resolve(dir), resolve(dirname(headPath))].includes(resolve(dirname(watermarkPath)))) {
    throw new LedgerError("config_invalid");
  }
  return { dir, headPath, keys, activeKid, retentionDays: backupDays + RETENTION_MARGIN_DAYS, ...(watermarkPath ? { watermarkPath } : {}) };
}

function derived(key: Buffer, purpose: "mac" | "pseudonym"): Buffer {
  return createHmac("sha256", key).update(`amanah-deletion-ledger|${purpose}`).digest();
}

function keyOf(config: LedgerConfig, kid: string): Buffer {
  const key = config.keys.get(kid);
  if (!key) throw new LedgerError("unknown_key");
  return key;
}

/** Keyed and account-specific: without the key it cannot be computed from an id or an e-mail address. */
export function pseudonymFor(config: LedgerConfig, userId: string, kid: string = config.activeKid): string {
  return createHmac("sha256", derived(keyOf(config, kid), "pseudonym")).update(userId).digest("base64url");
}

function macOf(config: LedgerConfig, entry: Omit<LedgerEntry, "mac">): string {
  const { epoch, seq, at, type, kid, subject, purpose, upTo, cancels, coversFrom, prev } = entry;
  const canonical = JSON.stringify([epoch, seq, at, type, kid, subject ?? null, purpose ?? null, upTo ?? null, cancels ?? null, coversFrom ?? null, prev]);
  return createHmac("sha256", derived(keyOf(config, kid), "mac")).update(canonical).digest("base64url");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function headMacOf(config: LedgerConfig, head: Omit<LedgerHead, "headMac">): string {
  return createHmac("sha256", derived(keyOf(config, head.kid), "mac"))
    .update(JSON.stringify(["head", head.epoch, head.seq, head.mac, head.at ?? null]))
    .digest("base64url");
}

function ledgerPath(config: LedgerConfig): string {
  return join(config.dir, LEDGER_FILE);
}

function writeDurably(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.tmp`;
  const fd = openSync(temp, "w", 0o600);
  try {
    writeSync(fd, content);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, path);
}

function appendDurably(path: string, line: string): void {
  // A crash may have left the last entry complete but without its line end.
  const complete = !existsSync(path) || readFileSync(path, "utf8").endsWith("\n");
  const fd = openSync(path, "a", 0o600);
  try {
    writeSync(fd, complete ? line : `\n${line}`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function writeHead(config: LedgerConfig, last: LedgerEntry, now: Date = new Date()): void {
  const head = { epoch: last.epoch, seq: last.seq, mac: last.mac, kid: config.activeKid, at: now.toISOString() };
  const line = `${JSON.stringify({ ...head, headMac: headMacOf(config, head) })}\n`;
  writeDurably(config.headPath, line);
  // The watermark only ever moves forward (a restored older ledger must not pull it back).
  if (config.watermarkPath) {
    const current = readSignedMark(config, config.watermarkPath);
    if (!current || !isAhead(current, head)) writeDurably(config.watermarkPath, line);
  }
}

function isAhead(a: { epoch: number; seq: number }, b: { epoch: number; seq: number }): boolean {
  return a.epoch > b.epoch || (a.epoch === b.epoch && a.seq > b.seq);
}

function readSignedMark(config: LedgerConfig, path: string): LedgerHead | null {
  if (!existsSync(path)) return null;
  let head: LedgerHead;
  try {
    head = JSON.parse(readFileSync(path, "utf8")) as LedgerHead;
  } catch {
    throw new LedgerError("ledger_tampered");
  }
  const { headMac, ...rest } = head;
  if (!same(headMac ?? "", headMacOf(config, rest))) throw new LedgerError("ledger_tampered");
  return head;
}

function readHead(config: LedgerConfig): LedgerHead | null {
  return readSignedMark(config, config.headPath);
}

/** Signature of the database anchor, so that the copy in every database backup is authenticated too. */
export function anchorMacOf(
  config: LedgerConfig,
  anchor: { epoch: number; seq: number },
  at: Date = new Date(),
  kid: string = config.activeKid,
  generation = 0
): string {
  const ms = at.getTime();
  const mac = createHmac("sha256", derived(keyOf(config, kid), "mac"))
    .update(JSON.stringify(["anchor", anchor.epoch, anchor.seq, ms, generation]))
    .digest("base64url");
  return `${kid}.${ms}.${generation}.${mac}`;
}

/** Time the anchor was written (signed): roughly the moment the database was last reconciled. */
export function anchorTime(anchor: LedgerAnchor): Date | null {
  const ms = Number(anchor.mac?.split(".")[1]);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms) : null;
}

/** Database generation the anchor was written with (signed). */
export function anchorGeneration(anchor: LedgerAnchor): number {
  const g = Number(anchor.mac?.split(".")[2]);
  return Number.isInteger(g) && g >= 0 ? g : -1;
}

/**
 * An anchor read from the database must carry a valid signature; a missing anchor is fine (empty database).
 * `dbGeneration`: current value of the sequence `deletion_ledger_generation` in this database. A copied anchor row
 * from a newer database carries a generation this (older) database never reached: refused (Fable NP2-H3).
 */
export function checkAnchor(config: LedgerConfig, anchor: LedgerAnchor | null, dbGeneration?: number): void {
  if (!anchor) return;
  if (!anchor.mac) throw new LedgerError("anchor_unsigned");
  const parts = anchor.mac.split(".");
  if (parts.length !== 4) throw new LedgerError("ledger_tampered");
  const [kid, ms, gen] = parts;
  const at = new Date(Number(ms));
  const generation = Number(gen);
  if (!kid || !Number.isFinite(at.getTime()) || !Number.isInteger(generation)) throw new LedgerError("ledger_tampered");
  if (!same(anchor.mac, anchorMacOf(config, anchor, at, kid, generation))) throw new LedgerError("ledger_tampered");
  if (dbGeneration !== undefined && generation > dbGeneration) throw new LedgerError("anchor_transplanted");
}

/** Tolerance for clock differences when the clock is compared with the last seen time. */
export const CLOCK_TOLERANCE_MS = 2 * 60 * 1000;

/**
 * The clock must not be behind the last time the ledger or the database saw (Fable NP2-H2): setting the clock back
 * would otherwise hide a long standstill or a rollback.
 */
export function checkClock(config: LedgerConfig, anchor: LedgerAnchor | null, now: Date = new Date()): void {
  const head = readHead(config);
  const seen = Math.max(head?.at ? new Date(head.at).getTime() : 0, anchor ? anchorTime(anchor)?.getTime() ?? 0 : 0);
  if (seen - now.getTime() > CLOCK_TOLERANCE_MS) throw new LedgerError("clock_moved_back");
}

/** Rewrites head and watermark with the current time: the heartbeat checked at the next start. */
export function touchMarks(config: LedgerConfig, entries: LedgerEntry[], now: Date = new Date()): void {
  if (entries.length) writeHead(config, entries.at(-1)!, now);
}

export function headOf(config: LedgerConfig): LedgerHead | null {
  return readHead(config);
}

function confirmPath(config: LedgerConfig): string {
  return `${config.headPath}.confirmed`;
}

function confirmMacOf(config: LedgerConfig, c: { epoch: number; seq: number; at: string; kid: string }): string {
  return createHmac("sha256", derived(keyOf(config, c.kid), "mac")).update(JSON.stringify(["confirm", c.epoch, c.seq, c.at])).digest("base64url");
}

/**
 * Freshness after a long standstill (owner order 01.12.2026): a server snapshot or a restore of all volumes sets
 * database, ledger, head and watermark back together, and then every check above passes. Therefore a start after
 * more than `maxGapMs` without heartbeat is refused until an operator has compared the ledger with the newest copy
 * kept OFF the server (`deletion-ledger.mjs confirm-fresh --external=<head.json>`), which writes a signed confirmation.
 */
export function checkFreshness(config: LedgerConfig, entries: LedgerEntry[], maxGapMs: number, now: Date = new Date()): void {
  const head = readHead(config);
  const last = entries.at(-1);
  if (!head || !last) return;
  const at = head.at ? new Date(head.at).getTime() : 0;
  if (now.getTime() - at <= maxGapMs) return;
  const path = confirmPath(config);
  if (!existsSync(path)) throw new LedgerError("freshness_unconfirmed");
  let c: { epoch: number; seq: number; at: string; kid: string; mac: string };
  try {
    c = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new LedgerError("ledger_tampered");
  }
  if (!same(c.mac ?? "", confirmMacOf(config, c))) throw new LedgerError("ledger_tampered");
  // The confirmation must be newer than the last heartbeat and fit exactly this ledger end.
  if (new Date(c.at).getTime() < at || c.epoch !== last.epoch || c.seq !== last.seq) throw new LedgerError("freshness_unconfirmed");
}

/**
 * Compares the ledger with an external copy of its head (owner copy kept OFF the server) and, if the ledger is not
 * behind it, writes the signed confirmation that lets the next start go ahead after a standstill.
 * Local files are refused (Fable NP2-H2): a path inside the ledger, head or watermark folder, or content identical to
 * the current head or watermark proves nothing. Only right after a total loss, when the volumes were filled from that
 * very copy, `sameAsRestoredCopy` allows identical content (documented recovery, 09 §12.5).
 */
export function confirmFreshness(
  config: LedgerConfig,
  externalHeadPath: string,
  now: Date = new Date(),
  sameAsRestoredCopy = false
): { externalSeq: number; externalEpoch: number; externalAt: string | null; ledgerSeq: number } {
  const local = [config.dir, dirname(config.headPath), ...(config.watermarkPath ? [dirname(config.watermarkPath)] : [])].map((d) => resolve(d));
  if (local.some((d) => resolve(externalHeadPath).startsWith(`${d}/`) || resolve(dirname(externalHeadPath)) === d)) {
    throw new LedgerError("external_copy_local");
  }
  const external = readSignedMark(config, externalHeadPath);
  if (!external) throw new LedgerError("head_missing");
  const raw = readFileSync(externalHeadPath, "utf8").trim();
  const localRaw = [config.headPath, config.watermarkPath].filter((p): p is string => Boolean(p) && existsSync(p!)).map((p) => readFileSync(p, "utf8").trim());
  if (!sameAsRestoredCopy && localRaw.includes(raw)) throw new LedgerError("external_copy_local");
  const entries = verifyLedger(config);
  const last = entries.at(-1);
  if (!last) throw new LedgerError("ledger_missing");
  if (isAhead(external, last)) throw new LedgerError("ledger_stale");
  const atExternal = entries.find((e) => e.epoch === external.epoch && e.seq === external.seq);
  if (atExternal && !same(atExternal.mac, external.mac)) throw new LedgerError("ledger_tampered");
  if (!atExternal && external.epoch === last.epoch) throw new LedgerError("ledger_tampered");
  const body = { epoch: last.epoch, seq: last.seq, at: now.toISOString(), kid: config.activeKid };
  writeDurably(confirmPath(config), `${JSON.stringify({ ...body, mac: confirmMacOf(config, body) })}\n`);
  return { externalSeq: external.seq, externalEpoch: external.epoch, externalAt: external.at ?? null, ledgerSeq: last.seq };
}

function parseEntries(config: LedgerConfig): LedgerEntry[] {
  const lines = readFileSync(ledgerPath(config), "utf8").split("\n").filter(Boolean);
  let previous: LedgerEntry | null = null;
  return lines.map((line, index) => {
    let entry: LedgerEntry;
    try {
      entry = JSON.parse(line) as LedgerEntry;
    } catch {
      throw new LedgerError("ledger_tampered");
    }
    const { mac, ...rest } = entry;
    if (!same(mac ?? "", macOf(config, rest))) throw new LedgerError("ledger_tampered");
    const startsChain = entry.type === "genesis" || entry.type === "checkpoint";
    if (index === 0 ? !startsChain : startsChain) throw new LedgerError("ledger_tampered");
    if (previous && (entry.seq !== previous.seq + 1 || entry.prev !== previous.mac || entry.epoch !== previous.epoch)) {
      throw new LedgerError("ledger_tampered");
    }
    previous = entry;
    return entry;
  });
}

/**
 * Returns the checked entries, or an empty list when nothing exists yet. Fails closed: whatever
 * does not fit stops here, because a replay from a damaged ledger would miss deletions.
 */
export function verifyLedger(config: LedgerConfig, anchor: LedgerAnchor | null = null): LedgerEntry[] {
  const exists = existsSync(ledgerPath(config));
  const head = readHead(config);
  const watermark = config.watermarkPath ? readSignedMark(config, config.watermarkPath) : null;
  if (!exists) {
    if (head || anchor || watermark) throw new LedgerError("ledger_lost");
    return [];
  }
  const entries = parseEntries(config);
  if (entries.length === 0) throw new LedgerError("ledger_tampered");
  if (!head) throw new LedgerError("head_missing");
  const last = entries.at(-1)!;
  if (head.epoch !== last.epoch) throw new LedgerError("ledger_tampered");
  if (last.seq < head.seq) throw new LedgerError("ledger_truncated");
  // One entry ahead of the head is a crash between the two writes, nothing else is expected.
  if (last.seq > head.seq + 1) throw new LedgerError("ledger_tampered");
  const atHead = entries.find((e) => e.seq === head.seq);
  if (atHead && !same(atHead.mac, head.mac)) throw new LedgerError("ledger_tampered");
  if (last.seq === head.seq + 1) writeHead(config, last);
  if (anchor) {
    if (anchor.epoch > last.epoch) throw new LedgerError("ledger_lost");
    if (anchor.epoch === last.epoch && anchor.seq > last.seq) throw new LedgerError("ledger_truncated");
  }
  // Freshness: ledger and head restored together from an older copy are both formally valid; only a
  // newer independent mark reveals the rollback.
  if (config.watermarkPath) {
    if (!watermark) throw new LedgerError("watermark_missing");
    if (isAhead(watermark, last)) throw new LedgerError("ledger_stale");
    const atMark = entries.find((e) => e.seq === watermark.seq && e.epoch === watermark.epoch);
    if (atMark && !same(atMark.mac, watermark.mac)) throw new LedgerError("ledger_tampered");
    if (isAhead(last, watermark)) writeHead(config, last);
  }
  return entries;
}

function chainEntry(config: LedgerConfig, input: Omit<LedgerEntry, "mac" | "kid">): LedgerEntry {
  const body = { ...input, kid: config.activeKid };
  return { ...body, mac: macOf(config, body) };
}

function append(config: LedgerConfig, entries: LedgerEntry[], input: Pick<LedgerEntry, "at" | "type"> & Partial<LedgerEntry>): LedgerEntry {
  const last = entries.at(-1)!;
  const entry = chainEntry(config, { ...input, epoch: last.epoch, seq: last.seq + 1, prev: last.mac });
  appendDurably(ledgerPath(config), `${JSON.stringify(entry)}\n`);
  writeHead(config, entry);
  return entry;
}

/** The ledger starts here: deletions before `coversFrom` are not known to it. */
export function initLedger(config: LedgerConfig, now: Date = new Date(), epoch = 1): LedgerEntry[] {
  // A watermark of an older epoch is legitimately behind a new epoch; writeHead moves it forward.
  const entry = chainEntry(config, { epoch, seq: 1, at: now.toISOString(), type: "genesis", coversFrom: now.toISOString(), prev: "" });
  writeDurably(ledgerPath(config), `${JSON.stringify(entry)}\n`);
  writeHead(config, entry);
  return [entry];
}

export function openLedger(config: LedgerConfig, anchor: LedgerAnchor | null = null, now: Date = new Date()): LedgerEntry[] {
  const entries = verifyLedger(config, anchor);
  return entries.length ? entries : initLedger(config, now);
}

export interface DeletionEvent {
  kind: DeletionKind;
  userId: string;
  purpose?: string;
  upTo?: Date;
}

/** Written before the deletion, so that a crash in between cannot leave a deletion unrecorded. */
export function recordDeletion(config: LedgerConfig, event: DeletionEvent, now: Date = new Date()): LedgerEntry {
  // Never creates a ledger (Fable NP2-H1): missing files at runtime are a failure, not a fresh start.
  const entries = verifyLedger(config);
  if (entries.length === 0) throw new LedgerError("ledger_missing");
  return append(config, entries, {
    at: now.toISOString(),
    type: event.kind,
    subject: pseudonymFor(config, event.userId),
    ...(event.purpose ? { purpose: event.purpose } : {}),
    ...(event.upTo ? { upTo: event.upTo.toISOString() } : {}),
  });
}

/** The deletion failed: the data still exists and must not be removed by a later replay. */
export function cancelDeletion(config: LedgerConfig, seq: number, now: Date = new Date()): void {
  append(config, verifyLedger(config), { at: now.toISOString(), type: "cancelled", cancels: seq });
}

/** Removes entries past the retention. The checkpoint states what is no longer known. */
export function purgeLedger(config: LedgerConfig, now: Date = new Date()): number {
  const entries = verifyLedger(config);
  if (entries.length === 0) return 0;
  const cutoff = new Date(now.getTime() - config.retentionDays * DAY_MS).toISOString();
  const keptAll = entries.slice(1).filter((e) => e.at >= cutoff);
  // A cancellation whose deletion is gone has nothing left to cancel.
  const present = new Set(keptAll.map((e) => e.seq));
  const kept = keptAll.filter((e) => e.cancels === undefined || present.has(e.cancels));
  const removed = entries.length - 1 - kept.length;
  if (removed === 0) return 0;
  // Sequence numbers keep running, so the head and the database anchor stay comparable. The entries
  // are signed anew as a chain; the checkpoint binds them to the old end of the ledger.
  const last = entries.at(-1)!;
  const checkpoint = chainEntry(config, { epoch: last.epoch, seq: last.seq + 1, at: now.toISOString(), type: "checkpoint", coversFrom: cutoff, prev: last.mac });
  const lines: LedgerEntry[] = [checkpoint];
  // Pseudonyms stay under their old key: a kept entry keeps its kid and is signed with it.
  const seqMap = new Map<number, number>();
  for (const entry of kept) {
    const previous = lines.at(-1)!;
    const seq = previous.seq + 1;
    seqMap.set(entry.seq, seq);
    const cancels = entry.cancels === undefined ? undefined : seqMap.get(entry.cancels);
    const body: Omit<LedgerEntry, "mac"> = { ...entry, seq, prev: previous.mac, ...(cancels === undefined ? {} : { cancels }) };
    delete (body as Partial<LedgerEntry>).mac;
    lines.push({ ...body, mac: macOf(config, body) });
  }
  writeDurably(ledgerPath(config), lines.map((e) => `${JSON.stringify(e)}\n`).join(""));
  writeHead(config, lines.at(-1)!);
  return removed;
}

/** Copies kept after a repair (".damaged-<ms>") go after the same retention as the entries (Fable NP-H2). */
export function purgeDamagedCopies(config: LedgerConfig, now: Date = new Date()): number {
  const cutoff = now.getTime() - config.retentionDays * DAY_MS;
  let removed = 0;
  for (const dir of new Set([config.dir, dirname(config.headPath), ...(config.watermarkPath ? [dirname(config.watermarkPath)] : [])])) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const m = name.match(/\.damaged-(\d+)$/);
      if (m && Number(m[1]) < cutoff) {
        rmSync(join(dir, name), { force: true });
        removed++;
      }
    }
  }
  return removed;
}

/**
 * A crash while writing can leave half a line at the end. That entry never took effect: the deletion
 * only follows a complete entry. Removes just this tail and keeps a copy. Anything else stays an error,
 * and the head must confirm what remains. Returns false when there is no such tail.
 */
export function repairTornTail(config: LedgerConfig, anchor: LedgerAnchor | null, now: Date = new Date()): boolean {
  const path = ledgerPath(config);
  const raw = readFileSync(path, "utf8");
  const tail = raw.slice(raw.lastIndexOf("\n") + 1);
  if (!tail) return false;
  try {
    JSON.parse(tail);
    return false;
  } catch {
    // Half a line, as expected.
  }
  const copy = `${path}.damaged-${now.getTime()}`;
  renameSync(path, copy);
  writeDurably(path, raw.slice(0, raw.length - tail.length));
  try {
    verifyLedger(config, anchor);
  } catch (error) {
    renameSync(copy, path);
    throw error;
  }
  return true;
}

/**
 * The head is lost or damaged while the ledger is intact, for example with its volume. Only the
 * database anchor can then reveal a cut-off ledger, so it is required.
 */
export function rebuildHead(config: LedgerConfig, anchor: LedgerAnchor | null, now: Date = new Date()): void {
  if (!anchor) throw new LedgerError("head_missing");
  const entries = parseEntries(config);
  const last = entries.at(-1);
  if (!last) throw new LedgerError("ledger_tampered");
  if (anchor.epoch > last.epoch) throw new LedgerError("ledger_lost");
  if (anchor.epoch === last.epoch && anchor.seq > last.seq) throw new LedgerError("ledger_truncated");
  if (existsSync(config.headPath)) renameSync(config.headPath, `${config.headPath}.damaged-${now.getTime()}`);
  writeHead(config, last);
}

/** Only on an explicit decision after a real loss. Backups older than this moment are then refused. */
export function acceptLedgerLoss(config: LedgerConfig, anchor: LedgerAnchor | null, now: Date = new Date()): LedgerEntry[] {
  let epoch = anchor?.epoch ?? 0;
  try {
    epoch = Math.max(epoch, readHead(config)?.epoch ?? 0);
  } catch {
    // A damaged head cannot be trusted either; the new epoch still moves past the anchor.
  }
  try {
    if (config.watermarkPath) epoch = Math.max(epoch, readSignedMark(config, config.watermarkPath)?.epoch ?? 0);
  } catch {
    // Same for a damaged watermark.
  }
  if (existsSync(ledgerPath(config))) renameSync(ledgerPath(config), `${ledgerPath(config)}.damaged-${now.getTime()}`);
  return initLedger(config, now, epoch + 1);
}

export function ledgerCoversFrom(entries: LedgerEntry[]): Date {
  return new Date(entries[0].coversFrom ?? entries[0].at);
}

export function assertBackupCovered(entries: LedgerEntry[], backupTakenAt: Date): void {
  if (backupTakenAt < ledgerCoversFrom(entries)) throw new LedgerError("backup_not_covered");
}

/**
 * The time a backup was taken comes from the signed anchor inside it, not from a file name or a parameter
 * (Fable NP-H2): the anchor is rewritten at every reconciliation (15 min), so the backup is at most that much
 * newer. A given time that does not fit is refused.
 */
export function backupTimeFromAnchor(anchor: LedgerAnchor | null, givenTakenAt?: Date): Date {
  if (!anchor) throw new LedgerError("anchor_missing");
  const at = anchorTime(anchor);
  if (!at) throw new LedgerError("anchor_unsigned");
  if (givenTakenAt) {
    // A backup cannot be older than the anchor it contains. A later given time is harmless: the coverage check uses
    // the (earlier) anchor time anyway, which is the stricter choice (Fable NP2-N4).
    if (givenTakenAt.getTime() - at.getTime() < -5 * 60 * 1000) throw new LedgerError("backup_time_mismatch");
  }
  return at;
}

export function lockForRestore(config: LedgerConfig, now: Date = new Date()): void {
  writeDurably(join(config.dir, LOCK_FILE), `${now.toISOString()}\n`);
}

export function unlockAfterRestore(config: LedgerConfig): void {
  rmSync(join(config.dir, LOCK_FILE), { force: true });
}

export function isRestorePending(config: LedgerConfig): boolean {
  return existsSync(join(config.dir, LOCK_FILE));
}

/** Plain SQL in both callers, so the script and the application behave identically. */
export interface ReplayDb {
  rows(sql: string): Promise<{ id: string }[]>;
  exec(sql: string, params: unknown[]): Promise<number>;
}

export interface ReplayResult {
  accounts: number;
  folders: number;
  versions: number;
  consents: number;
  /** Accounts whose password changed after the restored state: old password and sessions invalid. */
  credentials?: number;
  /** All sessions and unused one-time links removed because the database is behind the ledger (restore). */
  sessions?: number;
  /** Deletions applied for entries older than LATE_MS: data that reappeared (ALARM), not a deletion in progress. */
  late?: number;
  /** The database was recognised as restored (set back). */
  restored?: boolean;
}

/** A deletion recorded within this time may still be in progress (record → delete); not counted as reappeared. */
export const LATE_MS = 5 * 60 * 1000;

const UTC = "::timestamptz AT TIME ZONE 'UTC'";
/** Placeholder hash that never matches a password: the person sets a new one with the reset link. */
export const RESET_REQUIRED_HASH = "!restore-reset-required";
/** Database anchor older than the ledger heartbeat by more than this: the database was restored. */
export const RESTORE_DETECT_MS = 30 * 60 * 1000;

/** True when the database is older than what the ledger has seen: it was restored (or set back by hand). */
export function isDatabaseBehind(config: LedgerConfig, anchor: LedgerAnchor | null, entries: LedgerEntry[]): boolean {
  if (!anchor) return false;
  const at = anchorTime(anchor)?.getTime() ?? 0;
  const head = readHead(config);
  const heartbeat = head?.at ? new Date(head.at).getTime() : 0;
  const lastEntry = entries.length ? new Date(entries.at(-1)!.at).getTime() : 0;
  return Math.max(heartbeat, lastEntry) - at > RESTORE_DETECT_MS;
}

/**
 * Applies the deletions to the database. Safe to repeat. Conditions on the times keep everything
 * that came into being after a deletion: a folder saved anew afterwards stays.
 * `dbAnchor`: the anchor read from this database. Password changes newer than it are applied (the old
 * password from the backup must not work again); if the database is behind the ledger, every session and
 * unused one-time link is removed as well (owner order 01.12.2026, Fable NP-M3).
 */
export async function replayDeletions(
  db: ReplayDb,
  config: LedgerConfig,
  entries: LedgerEntry[],
  dbAnchor: LedgerAnchor | null = null,
  /**
   * true: restore (explicit restore, or database generation behind the external reference); false: not a restore;
   * undefined: no reference available (development) — fall back to the time-based detection.
   */
  assumeRestore: boolean | undefined = undefined,
): Promise<ReplayResult> {
  const cancelled = new Set(entries.filter((e) => e.type === "cancelled").map((e) => e.cancels));
  const ids = (await db.rows("SELECT id FROM users")).map((r) => r.id);
  const byPseudonym = new Map<string, string>();
  for (const kid of new Set(entries.map((e) => e.kid))) {
    for (const id of ids) byPseudonym.set(`${kid}|${pseudonymFor(config, id, kid)}`, id);
  }
  const anchorAt = dbAnchor ? anchorTime(dbAnchor)?.getTime() ?? 0 : Number.POSITIVE_INFINITY;
  // Passwords are only touched for a database that is really behind (restore), never because a single anchor step
  // was late or failed (Fable NP2-M1).
  const restored = assumeRestore ?? isDatabaseBehind(config, dbAnchor, entries);
  const result: ReplayResult = { accounts: 0, folders: 0, versions: 0, consents: 0, credentials: 0, sessions: 0, late: 0 };
  const lateBefore = Date.now() - LATE_MS;
  for (const entry of entries) {
    if (!entry.subject || cancelled.has(entry.seq)) continue;
    const userId = byPseudonym.get(`${entry.kid}|${entry.subject}`);
    if (!userId) continue;
    const late = new Date(entry.at).getTime() < lateBefore;
    let n = 0;
    if (entry.type === "account_deleted") {
      n = await db.exec(`DELETE FROM users WHERE id = $1 AND created_at <= $2${UTC}`, [userId, entry.at]);
      result.accounts += n;
    } else if (entry.type === "folder_deleted") {
      const v = await db.exec(`DELETE FROM amanah_data_versions WHERE user_id = $1 AND created_at <= $2${UTC}`, [userId, entry.at]);
      const f = await db.exec(`DELETE FROM amanah_data WHERE user_id = $1 AND updated_at <= $2${UTC}`, [userId, entry.at]);
      result.versions += v;
      result.folders += f;
      n = v + f;
    } else if (entry.type === "history_deleted") {
      n = await db.exec(`DELETE FROM amanah_data_versions WHERE user_id = $1 AND created_at <= $2${UTC}`, [userId, entry.upTo ?? entry.at]);
      result.versions += n;
    } else if (entry.type === "consent_withdrawn") {
      n = await db.exec(
        `UPDATE consent_records SET revoked_at = $3${UTC} WHERE user_id = $1 AND purpose = $2 AND revoked_at IS NULL AND granted_at <= $3${UTC}`,
        [userId, entry.purpose, entry.at],
      );
      result.consents += n;
    }
    if (late) result.late! += n;
    if (entry.type === "credentials_changed" && restored && new Date(entry.at).getTime() > anchorAt) {
      // Only changes the restored database does not know yet; never in normal operation (anchor is newer).
      const changed = await db.exec(`UPDATE users SET password_hash = $2 WHERE id = $1 AND password_hash <> $2`, [userId, RESET_REQUIRED_HASH]);
      await db.exec(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
      result.credentials! += changed;
    }
  }
  result.restored = restored;
  if (restored) {
    result.sessions = (await db.exec("DELETE FROM sessions", [])) + (await db.exec("DELETE FROM auth_tokens WHERE used_at IS NULL", []));
  }
  return result;
}

export function anchorOf(entries: LedgerEntry[]): LedgerAnchor {
  const last = entries.at(-1)!;
  return { epoch: last.epoch, seq: last.seq };
}

/**
 * Parameters: epoch, seq, signature (anchorMacOf with the generation from GENERATION_SQL). Only ever forward
 * (Fable NP2-H1): a smaller epoch/seq never overwrites a larger one.
 */
export const ANCHOR_SQL =
  "INSERT INTO deletion_ledger_anchor (id, epoch, seq, mac, updated_at) VALUES (1, $1, $2, $3, now()) ON CONFLICT (id) DO UPDATE SET epoch = EXCLUDED.epoch, seq = EXCLUDED.seq, mac = EXCLUDED.mac, updated_at = now() WHERE (EXCLUDED.epoch, EXCLUDED.seq) >= (deletion_ledger_anchor.epoch, deletion_ledger_anchor.seq)";
/** Next database generation for an anchor write. */
export const GENERATION_SQL = "SELECT nextval('deletion_ledger_generation')::bigint AS g";
/** Current database generation (without advancing it). */
export const CURRENT_GENERATION_SQL = "SELECT CASE WHEN is_called THEN last_value ELSE 0 END::bigint AS g FROM deletion_ledger_generation";
