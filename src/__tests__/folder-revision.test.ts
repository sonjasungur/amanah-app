import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as amanahDELETE, GET as amanahGET, PATCH as amanahPATCH, PUT as amanahPUT } from "@/app/api/amanah/route";
import { POST as restorePOST } from "@/app/api/amanah/history/[id]/restore/route";
import { resetRateLimits } from "@/lib/ai/rate-limit";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { clearOutbox } from "@/lib/server/mailer";
import { getMemoryStore } from "@/lib/server/memory-store";
import { getServerRepository, resetServerRepository } from "@/lib/server/repository";
import { FOLDER_CONFLICT_CODE, FOLDER_HEADERS, NO_FOLDER_REVISION } from "@/lib/storage/types";
import { browserRequest, registerVerified } from "./session-helpers";

/** Owner order D1: a write replaces the account folder only if it is based on the stored revision. */
const BASE = "http://localhost";
const withName = (name: string): AmanahOrdnerData => ({ ...defaultAmanahData, emergencyCard: { ...defaultAmanahData.emergencyCard, name } });

interface Claim {
  base?: string;
  own?: string[];
  writeId?: string;
}

function request(method: "PUT" | "PATCH" | "DELETE" | "GET", cookie: string, body?: unknown, claim: Claim = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (claim.base) headers[FOLDER_HEADERS.base] = claim.base;
  if (claim.own) headers[FOLDER_HEADERS.own] = claim.own.join(",");
  if (claim.writeId) headers[FOLDER_HEADERS.write] = claim.writeId;
  return browserRequest(`${BASE}/api/amanah`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, cookie);
}

const read = async (cookie: string) =>
  (await (await amanahGET(request("GET", cookie))).json()) as { data: AmanahOrdnerData | null; revision: string; writeId: string | null };
const put = (cookie: string, name: string, claim: Claim = {}) => amanahPUT(request("PUT", cookie, withName(name), claim));
const storedName = async (cookie: string) => (await read(cookie)).data?.emergencyCard.name;

async function account() {
  const email = `revision-${crypto.randomUUID()}@test.invalid`;
  const cookie = await registerVerified(BASE, email);
  const user = (await getServerRepository().findUserByEmail(email))!;
  return { cookie, userId: user.id };
}

async function expectConflict(response: Response) {
  expect(response.status).toBe(409);
  const body = await response.json();
  expect(body.code).toBe(FOLDER_CONFLICT_CODE);
  expect(body.data).toBeUndefined();
  return body as { revision: string; writeId: string | null };
}

beforeEach(() => {
  resetRateLimits();
  resetServerRepository();
  clearOutbox();
  globalThis.__amanahMemoryStore = undefined;
  delete process.env.AMANAH_SERVER_STORAGE;
  delete process.env.DATABASE_URL;
});

afterEach(() => vi.unstubAllEnvs());

describe("account folder revision", () => {
  it("a new account holds none; the first write creates it and returns the new revision", async () => {
    const { cookie } = await account();
    expect((await read(cookie)).revision).toBe(NO_FOLDER_REVISION);
    const created = await put(cookie, "Erster Stand", { base: NO_FOLDER_REVISION, writeId: "w1" });
    expect(created.status).toBe(200);
    const { revision } = await created.json();
    expect(await read(cookie)).toMatchObject({ revision, writeId: "w1" });
  });

  it("an outdated base replaces nothing, through PUT and PATCH", async () => {
    const { cookie } = await account();
    const first = (await (await put(cookie, "Alt", { base: NO_FOLDER_REVISION })).json()).revision as string;
    const second = (await (await put(cookie, "Neu", { base: first })).json()).revision as string;
    expect(second).not.toBe(first);
    expect((await expectConflict(await put(cookie, "Veralteter Tab", { base: first }))).revision).toBe(second);
    await expectConflict(await amanahPATCH(request("PATCH", cookie, { emergencyCard: withName("Veralteter Patch").emergencyCard }, { base: first })));
    expect(await storedName(cookie)).toBe("Neu");
    expect((await read(cookie)).revision).toBe(second);
  });

  it("a request without a base can create a folder but never replace one", async () => {
    const { cookie } = await account();
    expect((await put(cookie, "Angelegt")).status).toBe(200);
    await expectConflict(await put(cookie, "Alter Tab ohne Angabe"));
    expect(await storedName(cookie)).toBe("Angelegt");
  });

  it("of two writes from the same base exactly one wins", async () => {
    const { cookie } = await account();
    const base = (await (await put(cookie, "Ausgang", { base: NO_FOLDER_REVISION })).json()).revision as string;
    const answers = await Promise.all([put(cookie, "Tab A", { base, writeId: "a" }), put(cookie, "Tab B", { base, writeId: "b" })]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(await storedName(cookie)).toBe(answers[0].status === 200 ? "Tab A" : "Tab B");
  });

  it("an own write whose answer was lost does not count as a conflict", async () => {
    const { cookie } = await account();
    const base = (await (await put(cookie, "Ausgang", { base: NO_FOLDER_REVISION })).json()).revision as string;
    await put(cookie, "Antwort verloren", { base, writeId: "lost" });
    expect((await put(cookie, "Danach", { base, own: ["lost"], writeId: "next" })).status).toBe(200);
    // Naming someone else's write is only possible for the account itself; an unknown name changes nothing.
    await expectConflict(await put(cookie, "Fremd", { base, own: ["unbekannt"] }));
    expect(await storedName(cookie)).toBe("Danach");
  });

  it("an existing account without a stored revision is read as '0' and keeps working", async () => {
    const { cookie, userId } = await account();
    await put(cookie, "Bestand", { base: NO_FOLDER_REVISION });
    getMemoryStore().folderHeads.delete(userId); // rows from before the migration carry the column default
    expect(await read(cookie)).toMatchObject({ revision: "0", writeId: null });
    await expectConflict(await put(cookie, "Ohne Angabe"));
    expect((await put(cookie, "Fortgeschrieben", { base: "0" })).status).toBe(200);
    await expectConflict(await put(cookie, "Zweiter Tab von vorher", { base: "0" }));
    expect(await storedName(cookie)).toBe("Fortgeschrieben");
  });

  it("a folder deleted elsewhere is not brought back by an old tab", async () => {
    const { cookie, userId } = await account();
    const base = (await (await put(cookie, "Vorhanden", { base: NO_FOLDER_REVISION })).json()).revision as string;
    expect((await amanahDELETE(request("DELETE", cookie))).status).toBe(200);
    expect((await expectConflict(await put(cookie, "Wiederkehr", { base }))).revision).toBe(NO_FOLDER_REVISION);
    expect((await read(cookie)).revision).toBe(NO_FOLDER_REVISION);
    expect(await getServerRepository().getAmanahData(userId)).toBeNull();
  });

  it("restoring a version creates a new revision; a tab from before it conflicts", async () => {
    vi.stubEnv("AMANAH_DATA_HISTORY", "true");
    const { cookie, userId } = await account();
    const first = (await (await put(cookie, "Eins", { base: NO_FOLDER_REVISION })).json()).revision as string;
    const second = (await (await put(cookie, "Zwei", { base: first })).json()).revision as string;
    const [version] = await getServerRepository().listDataVersions(userId);
    const restored = await restorePOST(
      browserRequest(`${BASE}/api/amanah/history/${version.id}/restore`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }) }, cookie),
      { params: Promise.resolve({ id: version.id }) },
    );
    expect(restored.status).toBe(200);
    const { revision } = await restored.json();
    expect(revision).not.toBe(second);
    expect((await read(cookie)).revision).toBe(revision);
    await expectConflict(await put(cookie, "Tab von vor der Wiederherstellung", { base: second }));
    expect(await storedName(cookie)).toBe("Eins");
  });
});
