import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeData } from "@/lib/domain/migration";
import { getMemoryStore } from "@/lib/server/memory-store";
import { MemoryRepository } from "@/lib/server/repository/memory-repository";

// T-1 / Fable N3. The confirmation link value below is a plain readable sentence (owner decision 01.12.2026,
// option B): long enough for the token check (20-200 characters), clearly no key.
const DAY = 864e5;
const CONFIRMATION_LINK_VALUE = "link value of a test registration that the purge removes";
const NOW = new Date();
let repo: MemoryRepository;
function reset() {
  const s = getMemoryStore();
  s.users.clear();
  s.usersByEmail.clear();
  s.sessions.clear();
  s.amanahData.clear();
  s.consents = [];
  s.authTokens.clear();
  s.dataVersions = [];
}
async function account(email: string, ageMs: number) {
  const user = await repo.registerUser(email, "testpass12345", "Test");
  if ("error" in user) throw new Error(user.error);
  getMemoryStore().users.get(user.id)!.createdAt = new Date(NOW.getTime() - ageMs).toISOString();
  await repo.saveAmanahData(user.id, normalizeData({}));
  return user.id;
}
beforeEach(() => {
  reset();
  repo = new MemoryRepository();
});
afterEach(() => {
  vi.restoreAllMocks();
  reset();
});

describe("T-1 confirmation route after the purge (Fable N3)", () => {
  it("a registration removed between token check and confirmation answers 400, not 500", async () => {
    const { resetServerRepository } = await import("@/lib/server/repository");
    const { hashSessionToken } = await import("@/lib/server/crypto");
    const { POST } = await import("@/app/api/auth/verify-email/route");
    resetServerRepository();
    const id = await account("gone@test.invalid", 8 * DAY);
    await repo.createAuthToken(id, "verify_email", hashSessionToken(CONFIRMATION_LINK_VALUE), new Date(Date.now() + DAY));
    const real = MemoryRepository.prototype.markEmailVerified;
    const spy = vi.spyOn(MemoryRepository.prototype, "markEmailVerified").mockImplementation(async function (this: MemoryRepository, userId: string) {
      await this.deleteUnverifiedUser(userId, new Date(Date.now()));
      return real.call(this, userId);
    });
    const res = await POST(
      new Request("http://localhost/api/auth/verify-email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost", "x-forwarded-host": "localhost" },
        body: JSON.stringify({ token: CONFIRMATION_LINK_VALUE }),
      }),
    );
    spy.mockRestore();
    expect(res.status).toBe(400);
    expect(getMemoryStore().users.has(id)).toBe(false);
  });
});
