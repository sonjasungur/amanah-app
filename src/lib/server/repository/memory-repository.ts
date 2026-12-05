import { MIN_PASSWORD_LENGTH, PASSWORD_REQUIREMENT_ERROR } from "@/lib/auth/config";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { normalizeData } from "@/lib/domain/migration";
import type {
  AuthTokenPurpose,
  FolderCondition,
  PurchaseStatus,
  RepositoryConsent,
  RepositoryDataVersion,
  RepositoryDataVersionExport,
  RepositoryPurchase,
  RepositorySession,
  RepositoryUser,
  ServerRepository,
} from "./types";
import {
  getMemoryStore,
  createSessionToken,
} from "../memory-store";
import { hashPasswordServer, verifyPasswordServer } from "../crypto";
import { assertFolderCurrent, newFolderRevision, NO_FOLDER, type FolderHead } from "../folder-revision";
import { openFromStorage, sealForStorage } from "../data-encryption";
import {
  isDataHistoryEnabled,
  openVersion,
  openVersionOrNull,
  overlayVersions,
  planHistoryWrite,
  retentionCutoff,
  sealVersion,
  versionsToPrune,
  type ChangeType,
} from "../data-history";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class MemoryRepository implements ServerRepository {
  async registerUser(email: string, password: string, name: string): Promise<RepositoryUser | { error: string }> {
    const store = getMemoryStore();
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || password.length < MIN_PASSWORD_LENGTH) {
      return { error: PASSWORD_REQUIREMENT_ERROR };
    }
    if (store.usersByEmail.has(normalizedEmail)) {
      return { error: "Diese E-Mail ist bereits registriert." };
    }

    const user: RepositoryUser = {
      id: `user-${crypto.randomUUID()}`,
      email: normalizedEmail,
      name: name.trim() || normalizedEmail.split("@")[0],
      passwordHash: await hashPasswordServer(password),
      createdAt: new Date().toISOString(),
      emailVerifiedAt: null,
    };
    store.users.set(user.id, user);
    store.usersByEmail.set(normalizedEmail, user.id);
    return user;
  }

  async authenticateUser(email: string, password: string): Promise<RepositoryUser | null> {
    const store = getMemoryStore();
    const userId = store.usersByEmail.get(normalizeEmail(email));
    if (!userId) return null;
    const user = store.users.get(userId);
    if (!user) return null;
    return (await verifyPasswordServer(password, user.passwordHash)) ? user : null;
  }

  async createSession(userId: string): Promise<RepositorySession> {
    const store = getMemoryStore();
    const session: RepositorySession = {
      token: createSessionToken(),
      userId,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    };
    store.sessions.set(session.token, session);
    return session;
  }

  async getSessionByToken(token: string): Promise<RepositorySession | null> {
    const store = getMemoryStore();
    const session = store.sessions.get(token);
    if (!session) return null;
    if (new Date(session.expiresAt) < new Date()) {
      store.sessions.delete(token);
      return null;
    }
    return session;
  }

  async deleteSession(token: string): Promise<void> {
    getMemoryStore().sessions.delete(token);
  }

  async getUserById(userId: string): Promise<RepositoryUser | null> {
    return getMemoryStore().users.get(userId) ?? null;
  }

  async getAmanahData(userId: string): Promise<AmanahOrdnerData | null> {
    const stored = getMemoryStore().amanahData.get(userId);
    return stored ? normalizeData(openFromStorage<Partial<AmanahOrdnerData>>(stored, userId)) : null;
  }

  async getAmanahFolder(userId: string): Promise<{ data: AmanahOrdnerData | null; head: FolderHead }> {
    const head = this.headOf(userId);
    return { data: await this.getAmanahData(userId), head };
  }

  private headOf(userId: string): FolderHead {
    const store = getMemoryStore();
    if (!store.amanahData.has(userId)) return NO_FOLDER;
    return store.folderHeads.get(userId) ?? { revision: "0", writeId: null };
  }

  async saveAmanahData(userId: string, data: AmanahOrdnerData, condition?: FolderCondition): Promise<AmanahOrdnerData> {
    const normalized = normalizeData(data);
    const saved = { ...normalized, lastSaved: new Date().toISOString() };
    await this.assertFolderReadable(userId);
    // Check and write without an await between them: nothing can slip in.
    if (condition) assertFolderCurrent(this.headOf(userId), condition);
    this.writeFolder(userId, saved, "save", condition);
    return saved;
  }

  async assertFolderReadable(userId: string): Promise<void> {
    await this.getAmanahData(userId);
  }

  private writeFolder(userId: string, saved: AmanahOrdnerData, changeType: ChangeType, condition?: FolderCondition): void {
    const store = getMemoryStore();
    if (isDataHistoryEnabled()) this.recordVersion(userId, saved, changeType);
    // Same storage boundary as Postgres: sealed when keys are configured.
    store.amanahData.set(userId, sealForStorage(saved, userId) as AmanahOrdnerData);
    store.folderHeads.set(userId, { revision: condition?.next ?? newFolderRevision(), writeId: condition?.writeId ?? null });
  }

  private versionsOf(userId: string) {
    return getMemoryStore().dataVersions.filter((v) => v.userId === userId).sort((a, b) => b.seq - a.seq);
  }

  private recordVersion(userId: string, after: AmanahOrdnerData, changeType: ChangeType): void {
    const store = getMemoryStore();
    const stored = store.amanahData.get(userId);
    if (!stored) return;
    const before = normalizeData(openFromStorage<Partial<AmanahOrdnerData>>(stored, userId));
    const latest = this.versionsOf(userId)[0];
    const plan = planHistoryWrite({
      before,
      after,
      changeType,
      latest: latest ? { row: latest, payload: openVersionOrNull(latest.data, userId, latest.seq) } : null,
    });
    if (plan.kind === "none") return;
    const { stored: data, sizeBytes } = sealVersion(plan.payload, userId);
    if (plan.kind === "extend") {
      Object.assign(latest, { data, sizeBytes });
    } else {
      store.dataVersions.push({ id: crypto.randomUUID(), userId, seq: plan.seq, changeType, sizeBytes, data, createdAt: new Date() });
    }
    const prune = new Set(versionsToPrune(this.versionsOf(userId)));
    store.dataVersions = store.dataVersions.filter((v) => !prune.has(v.id));
  }

  async listDataVersions(userId: string): Promise<RepositoryDataVersion[]> {
    const cutoff = retentionCutoff();
    return this.versionsOf(userId)
      .filter((v) => v.createdAt >= cutoff)
      .map((v) => toDataVersion(v, openVersionOrNull(v.data, userId, v.seq)?.sections ?? []));
  }

  async getDataVersion(userId: string, versionId: string): Promise<RepositoryDataVersionExport | null> {
    const version = this.versionsOf(userId).find((v) => v.id === versionId && v.createdAt >= retentionCutoff());
    if (!version) return null;
    const payload = openVersionOrNull(version.data, userId, version.seq);
    return { ...toDataVersion(version, payload?.sections ?? []), prior: payload?.prior ?? null };
  }

  async exportDataVersions(userId: string): Promise<RepositoryDataVersionExport[]> {
    const store = getMemoryStore();
    const cutoff = retentionCutoff();
    store.dataVersions = store.dataVersions.filter((v) => v.userId !== userId || v.createdAt >= cutoff);
    return this.versionsOf(userId).map((v) => {
      const payload = openVersionOrNull(v.data, userId, v.seq);
      return { ...toDataVersion(v, payload?.sections ?? []), prior: payload?.prior ?? null };
    });
  }

  async restoreDataVersion(userId: string, versionId: string, allowedSections?: readonly string[], nextRevision?: string): Promise<AmanahOrdnerData | null> {
    const versions = this.versionsOf(userId);
    const target = versions.find((v) => v.id === versionId && v.createdAt >= retentionCutoff());
    const current = await this.getAmanahData(userId);
    if (!target || !current) return null;
    const chain = versions.filter((v) => v.seq >= target.seq).map((v) => openVersion(v.data, userId, v.seq));
    const saved = { ...normalizeData(overlayVersions(current, chain, allowedSections)), lastSaved: new Date().toISOString() };
    this.writeFolder(userId, saved, "restore", nextRevision ? { base: "", own: [], writeId: null, next: nextRevision } : undefined);
    return saved;
  }

  async deleteDataVersions(userId: string): Promise<void> {
    const store = getMemoryStore();
    store.dataVersions = store.dataVersions.filter((v) => v.userId !== userId);
  }

  async deleteDataVersionsUpTo(userId: string, versionId: string): Promise<boolean> {
    const store = getMemoryStore();
    const target = this.versionsOf(userId).find((v) => v.id === versionId);
    if (!target) return false;
    store.dataVersions = store.dataVersions.filter((v) => v.userId !== userId || v.seq > target.seq);
    return true;
  }

  async purgeExpiredDataVersions(now: Date = new Date()): Promise<number> {
    const store = getMemoryStore();
    const cutoff = retentionCutoff(now);
    const before = store.dataVersions.length;
    store.dataVersions = store.dataVersions.filter((v) => v.createdAt >= cutoff);
    return before - store.dataVersions.length;
  }

  async patchAmanahData(userId: string, partial: Partial<AmanahOrdnerData>, condition?: FolderCondition): Promise<AmanahOrdnerData> {
    // The head before reading: a write slipping in while reading must not be merged over.
    const before = this.headOf(userId);
    const existing = (await this.getAmanahData(userId)) ?? normalizeData({});
    if (condition) assertFolderCurrent(this.headOf(userId), condition);
    else if (this.headOf(userId).revision !== before.revision) return this.patchAmanahData(userId, partial);
    return this.saveAmanahData(userId, normalizeData({ ...existing, ...partial }), condition);
  }

  async deleteAmanahData(userId: string): Promise<void> {
    getMemoryStore().amanahData.delete(userId);
    await this.deleteDataVersions(userId);
  }

  async deleteUser(userId: string): Promise<void> {
    const store = getMemoryStore();
    const user = store.users.get(userId);
    this.deleteSessionsFor(userId);
    for (const [hash, token] of store.authTokens) {
      if (token.userId === userId) store.authTokens.delete(hash);
    }
    store.consents = store.consents.filter((c) => c.userId !== userId);
    // Purchases are kept anonymised (possible retention duties).
    for (const p of store.purchases) if (p.userId === userId) p.userId = null;
    store.amanahData.delete(userId);
    await this.deleteDataVersions(userId);
    store.users.delete(userId);
    if (user) store.usersByEmail.delete(user.email);
  }

  private isDeletableUnverified(user: RepositoryUser | undefined, createdAtOrBefore: Date): boolean {
    return Boolean(
      user && !user.emailVerifiedAt && !user.emailVerificationLegacyAt && new Date(user.createdAt).getTime() <= createdAtOrBefore.getTime()
    );
  }

  async listUnverifiedRegistrations(createdAtOrBefore: Date): Promise<Array<{ id: string; email: string }>> {
    return [...getMemoryStore().users.values()]
      .filter((u) => this.isDeletableUnverified(u, createdAtOrBefore))
      .map((u) => ({ id: u.id, email: u.email }));
  }

  async deleteUnverifiedUser(userId: string, createdAtOrBefore: Date): Promise<boolean> {
    if (!this.isDeletableUnverified(getMemoryStore().users.get(userId), createdAtOrBefore)) return false;
    await this.deleteUser(userId);
    return true;
  }

  private deleteSessionsFor(userId: string): void {
    const store = getMemoryStore();
    for (const [token, session] of store.sessions) {
      if (session.userId === userId) store.sessions.delete(token);
    }
  }

  async findUserByEmail(email: string): Promise<RepositoryUser | null> {
    const store = getMemoryStore();
    const id = store.usersByEmail.get(normalizeEmail(email));
    return id ? store.users.get(id) ?? null : null;
  }

  async markEmailVerified(userId: string): Promise<void> {
    const user = getMemoryStore().users.get(userId);
    if (user && !user.emailVerifiedAt) user.emailVerifiedAt = new Date().toISOString();
  }

  async updatePassword(userId: string, newPassword: string): Promise<void> {
    const user = getMemoryStore().users.get(userId);
    if (!user) return;
    user.passwordHash = await hashPasswordServer(newPassword);
    this.deleteSessionsFor(userId);
  }

  async createAuthToken(userId: string, purpose: AuthTokenPurpose, tokenHash: string, expiresAt: Date): Promise<void> {
    getMemoryStore().authTokens.set(tokenHash, { userId, purpose, expiresAt: expiresAt.toISOString(), usedAt: null });
  }

  async consumeAuthToken(tokenHash: string, purpose: AuthTokenPurpose): Promise<string | null> {
    const token = getMemoryStore().authTokens.get(tokenHash);
    if (!token || token.purpose !== purpose || token.usedAt || new Date(token.expiresAt) < new Date()) return null;
    token.usedAt = new Date().toISOString();
    return token.userId;
  }

  async invalidateAuthTokens(userId: string, purpose: AuthTokenPurpose): Promise<void> {
    const now = new Date().toISOString();
    for (const token of getMemoryStore().authTokens.values()) {
      if (token.userId === userId && token.purpose === purpose && !token.usedAt) token.usedAt = now;
    }
  }

  async listConsents(userId: string): Promise<RepositoryConsent[]> {
    return getMemoryStore()
      .consents.filter((c) => c.userId === userId)
      .map(toConsent);
  }

  async grantConsent(userId: string, purpose: string, textVersion: string): Promise<RepositoryConsent> {
    const record = { id: crypto.randomUUID(), userId, purpose, textVersion, grantedAt: new Date().toISOString(), revokedAt: null };
    getMemoryStore().consents.push(record);
    return toConsent(record);
  }

  async createPurchase(input: Omit<RepositoryPurchase, "id" | "createdAt">): Promise<RepositoryPurchase> {
    const purchase = { ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    getMemoryStore().purchases.push(purchase);
    return { ...purchase };
  }

  async getPurchaseByRef(providerRef: string): Promise<RepositoryPurchase | null> {
    const p = getMemoryStore().purchases.find((x) => x.providerRef === providerRef);
    return p ? { ...p } : null;
  }

  async transitionPurchase(providerRef: string, from: PurchaseStatus[], to: PurchaseStatus): Promise<boolean> {
    const p = getMemoryStore().purchases.find((x) => x.providerRef === providerRef);
    if (!p || !from.includes(p.status)) return false;
    p.status = to;
    return true;
  }

  async listPurchases(userId: string): Promise<RepositoryPurchase[]> {
    return getMemoryStore().purchases.filter((p) => p.userId === userId).map((p) => ({ ...p }));
  }

  async recordPaymentEvent(eventId: string): Promise<boolean> {
    const events = getMemoryStore().paymentEvents;
    if (events.has(eventId)) return false;
    events.add(eventId);
    return true;
  }

  async revokeConsent(userId: string, purpose: string): Promise<void> {
    const now = new Date().toISOString();
    for (const c of getMemoryStore().consents) {
      if (c.userId === userId && c.purpose === purpose && !c.revokedAt) c.revokedAt = now;
    }
  }

  async checkConnection(): Promise<boolean> {
    return true;
  }
}

function toConsent(c: RepositoryConsent & { userId: string }): RepositoryConsent {
  return { id: c.id, purpose: c.purpose, textVersion: c.textVersion, grantedAt: c.grantedAt, revokedAt: c.revokedAt };
}

export const memoryRepository = new MemoryRepository();

function toDataVersion(row: { id: string; changeType: string; createdAt: Date }, sections: string[]): RepositoryDataVersion {
  return { id: row.id, changeType: row.changeType, sections, createdAt: row.createdAt.toISOString() };
}
