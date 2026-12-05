import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { hasAuthSession, sessionUserId } from "@/lib/auth/api-auth-provider";
import { getStorageMode } from "@/lib/auth/config";
import { FREE_ACCOUNT_SECTIONS } from "@/lib/billing/plan-matrix";
import { pickDataFields } from "@/lib/store/store-utils";
import { cancelPendingSave, useAmanahStore } from "@/lib/store/use-amanah-store";
import { lastFolderHead, lastFolderWriteScope, loadAmanahData, saveAmanahData } from "./amanah-storage";
import { adoptFolderBase, rebaseFolder, matchesFolderBase, readFolderBase } from "./folder-base";
import { apiStorageProvider } from "./api-storage-provider";
import { getActiveStorageLabel } from "./storage-config";
import { FolderUnreadableError, NO_FOLDER_REVISION, RETRYABLE_SAVE_FAILURES, SAVE_FAILURE_MESSAGES, SaveFailedError } from "./types";
import { useSecretFindings } from "./secret-findings";
import {
  clearUnsentChange,
  deviceDataOwner,
  hasUnsentChangeOf,
  markDeviceDataOwner,
  markUnsentChangeOf,
  onDeviceDataWipe,
  wipeDeviceData,
} from "./device-data";

export type StorageLocationLabel = "local" | "api" | "local-demo";

export function getStorageLocationLabel(): StorageLocationLabel {
  return getActiveStorageLabel();
}

export function isRemotePersistenceActive(): boolean {
  return getStorageMode() === "api" && hasAuthSession();
}

export function hasMeaningfulLocalData(data: AmanahOrdnerData): boolean {
  if (data.lastSaved) return true;
  if (data.emergencyCard.name?.trim()) return true;
  if (data.userProfile.name?.trim()) return true;
  if (data.janazahWishes.fullName?.trim()) return true;
  if (data.janazahWishes.messageToFamily?.trim()) return true;
  if (data.janazahWishes.preferredMosque?.trim()) return true;
  if (data.debtsAmanah.length > 0) return true;
  if (data.digitalLegacy.length > 0) return true;
  if (data.familyMessage.familyLetter?.trim()) return true;
  if (data.checkProgress?.phase === "result") return true;
  if ((data.checkProgress?.index ?? 0) > 0) return true;
  if (Object.keys(data.checkProgress?.answers ?? {}).length > 0) return true;
  return JSON.stringify(data) !== JSON.stringify(defaultAmanahData);
}

/**
 * Without Plus access the account holds only the free sections, so what exists only in this
 * browser must not be overwritten on login. For free sections the account wins, unless it holds
 * nothing yet: then the entries from this browser count and are uploaded.
 */
export function keepLocalOnlySections(remote: AmanahOrdnerData, local: AmanahOrdnerData): AmanahOrdnerData {
  const merged: Record<string, unknown> = { ...remote };
  const account = remote as unknown as Record<string, unknown>;
  const defaults = defaultAmanahData as unknown as Record<string, unknown>;
  const isDefault = (key: string, value: unknown) => JSON.stringify(value) === JSON.stringify(defaults[key]);
  for (const [key, value] of Object.entries(local)) {
    if (key === "lastSaved" || isDefault(key, value)) continue;
    if (key === "familyConversation") continue; // free, handled per part below
    if (!(FREE_ACCOUNT_SECTIONS as readonly string[]).includes(key) || isDefault(key, account[key])) merged[key] = value;
  }
  // Free since 27.11.2026: talks and preparation notes each follow the free rule (account wins unless
  // it holds none yet), so notes kept only in this browser under the old rule are not lost on login.
  const localTalk = local.familyConversation ?? defaultAmanahData.familyConversation;
  const accountTalk = remote.familyConversation ?? defaultAmanahData.familyConversation;
  merged.familyConversation = {
    talks: accountTalk.talks.length ? accountTalk.talks : localTalk.talks,
    topics: Object.keys(accountTalk.topics).length ? accountTalk.topics : localTalk.topics,
  };
  return merged as unknown as AmanahOrdnerData;
}

/** Whose folder was read in this session. Until then a save could replace what the account holds. */
const folderRead = create<{ userId: string | null }>(() => ({ userId: null }));
const setFolderReadFor = (userId: string | null) => folderRead.setState({ userId });
/** After a failed read: the state to compare with, so that what was typed since survives the next read. */
let unreadBaseline: { userId: string | null; data: AmanahOrdnerData } | null = null;
/** The last state both sides agreed on. */
let accountState: AmanahOrdnerData | null = null;
let runningSync: Promise<void> | null = null;

onDeviceDataWipe(() => {
  setFolderReadFor(null);
  unreadBaseline = null;
  accountState = null;
});

/**
 * A session ended (expired or refused by the server) without a logout. The working copy goes, unless
 * a change of that account is still waiting to be sent: it stays for that account only.
 */
export function discardDeviceDataWithoutSession(): void {
  const owner = deviceDataOwner();
  if (owner !== null && !hasUnsentChangeOf(owner)) wipeDeviceData();
}

/** True once the account folder was read for this session; before that, nothing may be merged in. */
export function isAccountFolderKnown(): boolean {
  const readFor = folderRead.getState().userId;
  return readFor !== null && readFor === sessionUserId();
}

const isAccountFolderPending = () => isRemotePersistenceActive() && !isAccountFolderKnown();

/**
 * True while a signed-in person's account folder has not been read. Nothing may offer input then: the
 * fields would look empty, and an entry made now would replace its whole section in the account.
 */
export function useAccountFolderPending(): boolean {
  return useSyncExternalStore(folderRead.subscribe, isAccountFolderPending, () => false);
}

function reportFolderUnreadable(error: FolderUnreadableError, baseline: AmanahOrdnerData): void {
  setFolderReadFor(null);
  unreadBaseline = { userId: sessionUserId(), data: baseline };
  useAmanahStore.setState({ folderProblem: "unreadable", saveStatus: "error", saveError: error.message });
}

const sameContent = (a: AmanahOrdnerData, b: AmanahOrdnerData) =>
  JSON.stringify({ ...a, lastSaved: null }) === JSON.stringify({ ...b, lastSaved: null });

async function saveToAccount(data: AmanahOrdnerData): Promise<void> {
  const result = await saveAmanahData(data);
  accountState = data;
  retryAttempt = 0;
  // Fable S4: the account took the folder; no refused fields are left.
  useSecretFindings.getState().clear();
  const userId = sessionUserId();
  if (userId) markDeviceDataOwner(userId);
  // "Saved" only for what the person sees now. A newer change is still on its way and keeps "saving".
  const current = pickDataFields(useAmanahStore.getState());
  if (!sameContent(current, data)) {
    useAmanahStore.setState({ saveStatus: "saving", saveError: null });
    return;
  }
  useAmanahStore.setState({
    saveStatus: result?.notStored?.length ? "partial" : "saved",
    saveError: null,
    saveNearLimit: result?.nearLimit === true,
    lastSaved: new Date().toISOString(),
  });
}

const isSaveFailure = (err: unknown, kind: SaveFailedError["kind"]) => err instanceof SaveFailedError && err.kind === kind;

/**
 * The account changed since this tab read it (owner order D1). Nothing was written: the account keeps
 * its newer state, this tab keeps the entries, and nothing is sent until the person decides. The unsent
 * mark stays, so that a reload keeps the entries too.
 */
function reportConflict(): void {
  const userId = sessionUserId();
  if (userId) markUnsentChange(userId);
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  useAmanahStore.setState({ folderConflict: true, saveStatus: "error", saveError: SAVE_FAILURE_MESSAGES.conflict });
}

/** Saves to the account one after the other, so that an older answer never overtakes a newer state. */
let saveChain: Promise<unknown> = Promise.resolve();

const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000];
let retryAttempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRetry(): void {
  if (retryTimer || retryAttempt >= RETRY_DELAYS_MS.length) return;
  const delay = RETRY_DELAYS_MS[retryAttempt];
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (useAmanahStore.getState().saveStatus === "error") void persistStoreChanges();
  }, delay);
}

function reportSaveFailure(err: unknown): void {
  if (isSaveFailure(err, "conflict")) return reportConflict();
  if (err instanceof SaveFailedError && RETRYABLE_SAVE_FAILURES.includes(err.kind)) scheduleRetry();
  if (err instanceof SaveFailedError) useSecretFindings.getState().set([...err.findings]);
  useAmanahStore.setState({
    saveStatus: "error",
    saveError: err instanceof Error ? err.message : "Speicherung fehlgeschlagen. Deine Eingaben bleiben in diesem Tab erhalten.",
  });
}

if (typeof window !== "undefined") {
  // Back online: send what is waiting at once instead of waiting for the next retry.
  window.addEventListener("online", () => {
    if (useAmanahStore.getState().saveStatus === "error" && isRemotePersistenceActive()) {
      retryAttempt = 0;
      void persistStoreChanges();
    }
  });
}

let savesInFlight = 0;

/** Whether a save to the account has started and not yet been answered. */
export function isSaveInFlight(): boolean {
  return savesInFlight > 0;
}

/**
 * A save the browser may abort when the page goes away. Until the account confirms it, the change is
 * marked as unsent, so that the next load sends the newer browser state instead of overwriting it.
 */
async function saveTracked(data: AmanahOrdnerData): Promise<void> {
  const userId = sessionUserId();
  if (userId) markUnsentChange(userId);
  savesInFlight += 1;
  const run = saveChain.catch(() => undefined).then(() => saveToAccount(data));
  saveChain = run;
  try {
    await run;
  } finally {
    savesInFlight -= 1;
  }
  // Cleared only if nothing newer was typed meanwhile; that change is still waiting for its own save.
  const content = (folder: AmanahOrdnerData) => JSON.stringify({ ...folder, lastSaved: null });
  if (savesInFlight === 0 && content(pickDataFields(useAmanahStore.getState())) === content(data)) clearUnsentChange();
}

export async function persistStoreChanges(): Promise<void> {
  if (isRemotePersistenceActive() && !isAccountFolderKnown()) {
    // A read is running or has failed: never write over what is not known. Reading again keeps new input.
    await (runningSync ?? syncStoreWithRemoteAfterAuth());
    return;
  }

  const state = useAmanahStore.getState();
  const data = pickDataFields(state);

  if (isRemotePersistenceActive() && state.folderConflict) {
    reportConflict();
    return;
  }

  // Nothing of this tab is waiting: writing it again would only replace what another tab stored since.
  if (isRemotePersistenceActive() && accountState && savesInFlight === 0 && !hasUnsentChange() && sameContent(data, accountState)) {
    if (state.saveStatus === "saving") useAmanahStore.setState({ saveStatus: "saved", saveError: null });
    return;
  }

  if (!hasMeaningfulLocalData(data)) {
    useAmanahStore.setState({ saveStatus: "idle", saveError: null });
    return;
  }

  try {
    if (isRemotePersistenceActive()) {
      await saveTracked(data);
      return;
    }

    useAmanahStore.setState({
      saveStatus: "saved",
      saveError: null,
      lastSaved: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof FolderUnreadableError) {
      reportFolderUnreadable(err, accountState ?? data);
      return;
    }
    // A newer own write was already stored: send what the tab holds now on top of it.
    if (isSaveFailure(err, "superseded")) return persistStoreChanges();
    reportSaveFailure(err);
  }
}

const KEEPALIVE_MAX_BYTES = 60_000;
/** Whether this account left a page, or a save is running, with a change the account may not have received. */
function hasUnsentChange(): boolean {
  return hasUnsentChangeOf(sessionUserId());
}

function markUnsentChange(userId: string): void {
  markUnsentChangeOf(userId);
}

/**
 * The page goes away with a change not yet sent. Without this the next load would show the older
 * account state. Larger folders exceed what browsers finish for a leaving page: tried all the same.
 */
export function saveBeforeLeaving(): void {
  if (!isRemotePersistenceActive() || !isAccountFolderKnown() || useAmanahStore.getState().folderConflict) return;
  const data = pickDataFields(useAmanahStore.getState());
  if (!hasMeaningfulLocalData(data)) return;
  // The next page cannot know whether this request arrived, or arrived before it loads the account.
  const userId = sessionUserId();
  if (userId) markUnsentChange(userId);
  const body = JSON.stringify(data);
  if (new TextEncoder().encode(body).length > KEEPALIVE_MAX_BYTES) {
    void persistStoreChanges();
    return;
  }
  // The page may stay (hidden tab): only the account's answer makes it "saved".
  void apiStorageProvider.saveWhileLeaving(body).then((result) => {
    if (sessionUserId() !== userId) return;
    // No usable answer and the page is still here: send the ordinary way, which names the reason and retries.
    if (result === null) return void persistStoreChanges();
    if (result instanceof SaveFailedError) {
      if (result.kind === "conflict") reportConflict();
      return;
    }
    if (savesInFlight > 0 || !sameContent(pickDataFields(useAmanahStore.getState()), data)) return;
    accountState = data;
    clearUnsentChange();
    useAmanahStore.setState({ saveStatus: result.notStored?.length ? "partial" : "saved", saveError: null, lastSaved: new Date().toISOString() });
  });
}

export async function flushPendingSave(): Promise<void> {
  await persistStoreChanges();
}

/** What may be told after taking data over: "saved" and "partial" only once the storage confirmed it. */
export type ImportOutcome = "saved" | "partial" | "unsaved";

/**
 * Takes over data the person just confirmed (file import, guided entry) and sends it. `importData`
 * alone marks the state as saved, so nothing would reach the account until the next change.
 */
export function importOwnData(data: AmanahOrdnerData): Promise<ImportOutcome> {
  const { lastSaved } = useAmanahStore.getState();
  useAmanahStore.getState().importData(data);
  // In the account nothing is saved before the server confirms it.
  if (isRemotePersistenceActive()) useAmanahStore.setState({ saveStatus: "saving", lastSaved });
  return flushPendingSave().then(() => {
    const { saveStatus } = useAmanahStore.getState();
    return saveStatus === "saved" || saveStatus === "partial" ? saveStatus : "unsaved";
  });
}

/** What was confirmed last is no longer in the account (deleted): nothing may count as already stored. */
export function forgetAccountState(): void {
  accountState = null;
}

/** Resolves once every write already started has been answered. */
export async function settleSaves(): Promise<void> {
  await saveChain.catch(() => undefined);
}

/** The account was changed from this tab by other means (restore from the history). */
export function adoptAccountRevision(revision: string): void {
  forgetAccountState();
  adoptFolderBase(revision);
  clearUnsentChange();
  useAmanahStore.setState({ folderConflict: false });
}

/**
 * The person decides to continue from the account state: the unsaved entries of this tab are replaced.
 * What the account never holds (no Plus access) stays in this tab. False when it could not be read.
 */
export async function takeAccountState(): Promise<boolean> {
  cancelPendingSave();
  await saveChain.catch(() => undefined);
  let remote: AmanahOrdnerData;
  try {
    remote = await loadAmanahData();
  } catch (err) {
    if (err instanceof FolderUnreadableError) reportFolderUnreadable(err, pickDataFields(useAmanahStore.getState()));
    return false;
  }
  const local = pickDataFields(useAmanahStore.getState());
  const head = lastFolderHead();
  if (head) adoptAccountRevision(head.revision);
  const shown = lastFolderWriteScope() === "free_sections" ? keepUnstoredSections(remote, local) : remote;
  showAccountState(shown);
  useAmanahStore.setState({ folderConflict: false, saveError: null, ...(sameContent(shown, remote) ? {} : { saveStatus: "partial" as const }) });
  return true;
}

export function syncStoreWithRemoteAfterAuth(): Promise<void> {
  if (!isRemotePersistenceActive()) return Promise.resolve();
  const run = readAndMergeAccountFolder().finally(() => {
    if (runningSync === run) runningSync = null;
  });
  runningSync = run;
  return run;
}

/**
 * For a copy that already stood on an account folder: the sections a free account stores come from
 * the account alone, also when they are empty there. Only what the account never holds stays.
 */
function keepUnstoredSections(remote: AmanahOrdnerData, local: AmanahOrdnerData): AmanahOrdnerData {
  const merged: Record<string, unknown> = { ...remote };
  const defaults = defaultAmanahData as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(local)) {
    if (key === "lastSaved" || (FREE_ACCOUNT_SECTIONS as readonly string[]).includes(key)) continue;
    if (JSON.stringify(value) !== JSON.stringify(defaults[key])) merged[key] = value;
  }
  return merged as unknown as AmanahOrdnerData;
}

/** Takes what was just read into the tab; nothing of it is waiting to be sent. */
function showAccountState(data: AmanahOrdnerData): void {
  useAmanahStore.getState().importData(data);
  accountState = pickDataFields(useAmanahStore.getState());
}

/** Whether the tab holds something in a section a free account stores that the account does not. */
function freeSectionsDiffer(merged: AmanahOrdnerData, remote: AmanahOrdnerData): boolean {
  const keys = [...FREE_ACCOUNT_SECTIONS, "familyConversation"] as (keyof AmanahOrdnerData)[];
  return keys.some((key) => JSON.stringify(merged[key]) !== JSON.stringify(remote[key]));
}

/** Sends a merge made while reading. Until the account confirms it, it is not "saved". */
async function sendMerged(merged: AmanahOrdnerData): Promise<void> {
  const userId = sessionUserId();
  if (userId) markUnsentChange(userId);
  useAmanahStore.setState({ saveStatus: "saving" });
  await saveToAccount(merged);
  clearUnsentChange();
}

async function readAndMergeAccountFolder(): Promise<void> {
  const userId = sessionUserId();
  // The working copy of another account must never be shown to, or uploaded into, this one.
  const owner = deviceDataOwner();
  if (owner !== null && owner !== userId) wipeDeviceData();
  setFolderReadFor(null);
  useAmanahStore.setState({ saveStatus: "saving", saveError: null });
  const atStart = unreadBaseline?.userId === userId ? unreadBaseline.data : pickDataFields(useAmanahStore.getState());

  let remoteData: AmanahOrdnerData;
  try {
    remoteData = await loadAmanahData();
  } catch (err) {
    if (err instanceof FolderUnreadableError) {
      reportFolderUnreadable(err, atStart);
      return;
    }
    unreadBaseline = { userId, data: atStart };
    useAmanahStore.setState({ folderProblem: "load_failed", saveStatus: "error", saveError: "Daten konnten nicht vom Konto geladen werden." });
    return;
  }
  const head = lastFolderHead();
  const base = readFolderBase()?.base ?? null;
  setFolderReadFor(userId);
  unreadBaseline = null;
  accountState = remoteData;
  if (userId) markDeviceDataOwner(userId);
  useAmanahStore.setState({ folderProblem: null, folderConflict: false });

  try {
    // Read only now: what was entered while the account data was loading must not be lost.
    const localData = pickDataFields(useAmanahStore.getState());
    if (hasUnsentChange()) {
      // The tab holds entries the account has not confirmed. They go to the account only if it still
      // stands where they started; otherwise both stay as they are and the person decides.
      const nothingToLose = head?.revision === NO_FOLDER_REVISION && base === null;
      if (head && !nothingToLose && !matchesFolderBase(head) && !sameContent(localData, remoteData)) {
        reportConflict();
        return;
      }
      if (head) rebaseFolder(head);
      await saveToAccount(localData);
      clearUnsentChange();
      return;
    }
    if (head) rebaseFolder(head);
    const editedWhileLoading = (Object.keys(localData) as (keyof AmanahOrdnerData)[]).filter((key) => localData[key] !== atStart[key]);
    const withEdits = (base: AmanahOrdnerData): AmanahOrdnerData =>
      editedWhileLoading.reduce((data, key) => ({ ...data, [key]: localData[key] }), base);
    const remoteHasData = hasMeaningfulLocalData(remoteData);
    const localHasData = hasMeaningfulLocalData(localData);

    // Whether this copy stood on an existing folder, and whether the account changed since. Such a copy
    // is not new input: what was emptied or deleted elsewhere must not come back from it.
    const fromFolder = base !== null && base !== NO_FOLDER_REVISION;
    const accountMovedOn = head !== null && base !== null && head.revision !== base;

    if (lastFolderWriteScope() === "free_sections" && (remoteHasData || fromFolder)) {
      const merged = withEdits(fromFolder ? keepUnstoredSections(remoteData, localData) : keepLocalOnlySections(remoteData, localData));
      showAccountState(merged);
      if (editedWhileLoading.length > 0 || freeSectionsDiffer(merged, remoteData)) await sendMerged(merged);
      // Sections only this tab holds: the account has not got everything shown here.
      else if (!sameContent(merged, remoteData)) useAmanahStore.setState({ saveStatus: "partial" });
      else if (!hasMeaningfulLocalData(merged)) useAmanahStore.setState({ saveStatus: "idle", lastSaved: null });
      return;
    }

    if (!remoteHasData && fromFolder && accountMovedOn) {
      // Emptied or deleted elsewhere.
      const merged = withEdits(remoteData);
      showAccountState(merged);
      if (editedWhileLoading.length > 0) await sendMerged(merged);
      else useAmanahStore.setState({ saveStatus: "idle", saveError: null, lastSaved: null });
      return;
    }

    if (remoteHasData) {
      const remoteCheckEmpty =
        !remoteData.checkProgress ||
        (remoteData.checkProgress.phase !== "result" &&
          remoteData.checkProgress.index === 0 &&
          Object.keys(remoteData.checkProgress.answers ?? {}).length === 0);
      const localCheck = localData.checkProgress;
      const localCheckHasData =
        localCheck &&
        (localCheck.phase === "result" || localCheck.index > 0 || Object.keys(localCheck.answers ?? {}).length > 0);
      const takeLocalCheck = Boolean(!accountMovedOn && remoteCheckEmpty && localCheckHasData);
      const merged = withEdits(takeLocalCheck ? { ...remoteData, checkProgress: localCheck } : remoteData);
      showAccountState(merged);
      if (takeLocalCheck || editedWhileLoading.length > 0) await sendMerged(merged);
      return;
    }

    if (localHasData) {
      await sendMerged(localData);
      return;
    }

    useAmanahStore.setState({ saveStatus: "idle", saveError: null });
  } catch (err) {
    if (err instanceof FolderUnreadableError) {
      reportFolderUnreadable(err, remoteData);
      return;
    }
    if (isSaveFailure(err, "superseded")) return persistStoreChanges();
    if (isSaveFailure(err, "conflict")) return reportConflict();
    if (err instanceof SaveFailedError) useSecretFindings.getState().set([...err.findings]);
    useAmanahStore.setState({
      saveStatus: "error",
      saveError: err instanceof Error ? err.message : "Speichern nicht möglich — erneut versuchen",
    });
  }
}
