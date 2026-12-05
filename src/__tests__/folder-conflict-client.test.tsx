import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as amanahDELETE, GET as amanahGET, PUT as amanahPUT } from "@/app/api/amanah/route";
import { SaveStatusIndicator } from "@/components/storage/save-status-indicator";
import { GuardedTextarea } from "@/components/vorsorge/guarded-text";
import { resetRateLimits } from "@/lib/ai/rate-limit";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { I18nProvider } from "@/lib/i18n/context";
import { clearOutbox } from "@/lib/server/mailer";
import { getServerRepository, resetServerRepository } from "@/lib/server/repository";
import { clearUnsentChange, wipeDeviceData } from "@/lib/storage/device-data";
import { adoptAccountRevision, importOwnData, persistStoreChanges, saveBeforeLeaving, syncStoreWithRemoteAfterAuth, takeAccountState } from "@/lib/storage/store-sync";
import { pickDataFields } from "@/lib/store/store-utils";
import { flushBeforeSignOut, resetAmanahStore, useAmanahStore } from "@/lib/store/use-amanah-store";
import { browserRequest, registerVerified } from "./session-helpers";

/**
 * Owner order D1/K1: the browser side against the real account route. "Another tab or device" writes
 * straight into the repository; this tab only ever talks through fetch.
 */
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/config", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/config")>()),
  getStorageMode: () => "api",
  getAuthMode: () => "api",
}));
vi.mock("@/lib/auth/api-auth-provider", () => ({ hasAuthSession: () => true, sessionUserId: () => session.userId }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const BASE = "http://localhost";
let cookie = "";
let network: "up" | "down" | "read_fails" = "up";
let writes: number;

async function serve(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = init.method ?? "GET";
  if (network === "down" || (network === "read_fails" && method === "GET")) throw new TypeError("network");
  if (method !== "GET") writes += 1;
  const request = browserRequest(new URL(String(input), BASE).href, { method, headers: init.headers, body: init.body }, cookie);
  const handler = method === "PUT" ? amanahPUT : method === "DELETE" ? amanahDELETE : amanahGET;
  return handler(request);
}

const named = (name: string, data: AmanahOrdnerData = defaultAmanahData): AmanahOrdnerData => ({ ...data, emergencyCard: { ...data.emergencyCard, name } });
const server = () => getServerRepository();
const accountName = async () => (await server().getAmanahData(session.userId))?.emergencyCard.name;
const elsewhere = (name: string) => server().saveAmanahData(session.userId, named(name));
const store = () => useAmanahStore.getState();
const tabName = () => store().emergencyCard.name;
const type = (name: string) => useAmanahStore.setState({ emergencyCard: { ...store().emergencyCard, name } });

/** A signed-in tab that has read an existing folder. */
async function openTab(name = "Gemeinsamer Stand") {
  await elsewhere(name);
  await syncStoreWithRemoteAfterAuth();
  expect(tabName()).toBe(name);
}

beforeEach(async () => {
  resetRateLimits();
  resetServerRepository();
  clearOutbox();
  globalThis.__amanahMemoryStore = undefined;
  delete process.env.AMANAH_SERVER_STORAGE;
  delete process.env.DATABASE_URL;
  sessionStorage.clear();
  localStorage.clear();
  vi.stubEnv("AMANAH_PUBLIC_REGISTRATION_ENABLED", "true");
  const email = `conflict-${crypto.randomUUID()}@test.invalid`;
  cookie = await registerVerified(BASE, email);
  session.userId = (await server().findUserByEmail(email))!.id;
  wipeDeviceData();
  clearUnsentChange();
  useAmanahStore.setState({ ...defaultAmanahData, saveStatus: "idle", saveError: null, folderConflict: false, folderProblem: null, lastSaved: null });
  network = "up";
  writes = 0;
  vi.stubGlobal("fetch", vi.fn(serve));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("two tabs", () => {
  it("the outdated tab overwrites nothing, keeps its entries and says so", async () => {
    await openTab();
    await elsewhere("Neuer aus dem anderen Tab");
    type("Eingabe in diesem Tab");
    await persistStoreChanges();
    expect(await accountName()).toBe("Neuer aus dem anderen Tab");
    expect(tabName()).toBe("Eingabe in diesem Tab");
    expect(store()).toMatchObject({ folderConflict: true, saveStatus: "error" });
    expect(store().saveError).toContain("nichts überschrieben");

    // Nothing more is sent, not by a further edit and not while leaving.
    const sent = writes;
    type("Weitergetippt");
    await persistStoreChanges();
    saveBeforeLeaving();
    expect(writes).toBe(sent);
    expect(store().saveStatus).toBe("error");
  });

  it("a reload in the conflict keeps both sides", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    type("Nur in diesem Tab");
    await persistStoreChanges();
    await syncStoreWithRemoteAfterAuth();
    expect(tabName()).toBe("Nur in diesem Tab");
    expect(await accountName()).toBe("Neuer im Konto");
    expect(store().folderConflict).toBe(true);
  });

  it("taking over the account state is the person's decision; saving works again afterwards", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    type("Wird verworfen");
    await persistStoreChanges();
    expect(await takeAccountState()).toBe(true);
    expect(tabName()).toBe("Neuer im Konto");
    expect(store().folderConflict).toBe(false);
    type("Danach geändert");
    await persistStoreChanges();
    expect(await accountName()).toBe("Danach geändert");
    expect(store().saveStatus).toBe("saved");
  });

  it("if the account state cannot be read, the entries and the conflict stay", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    type("Bleibt hier");
    await persistStoreChanges();
    network = "read_fails";
    expect(await takeAccountState()).toBe(false);
    expect(tabName()).toBe("Bleibt hier");
    expect(store().folderConflict).toBe(true);
  });

  it("a tab without own changes simply takes the newer state on the next read", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    await syncStoreWithRemoteAfterAuth();
    expect(tabName()).toBe("Neuer im Konto");
    expect(store().folderConflict).toBe(false);
    expect(writes).toBe(0);
  });
});

describe("a tab with nothing of its own", () => {
  it("writes nothing on 'save' or logout, so an idle outdated tab neither replaces nor conflicts", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    writes = 0;
    await persistStoreChanges();
    await expect(flushBeforeSignOut()).resolves.toBe(true);
    expect(writes).toBe(0);
    expect(store().folderConflict).toBe(false);
    expect(await accountName()).toBe("Neuer im Konto");
  });

  it("a change taken back before it was sent needs no write", async () => {
    await openTab();
    useAmanahStore.setState({ saveStatus: "saving" });
    writes = 0;
    await persistStoreChanges();
    expect(writes).toBe(0);
    expect(store().saveStatus).toBe("saved");
  });
});

describe("the next page while the leaving page's write is still on its way", () => {
  it("is no conflict when that write arrives between the read and the next write", async () => {
    await openTab();
    type("Beim Verlassen unterwegs");
    let late: [RequestInfo | URL, RequestInit | undefined] | null = null;
    vi.mocked(fetch).mockImplementationOnce((input, init) => {
      late = [input, init];
      return new Promise<Response>(() => undefined); // the page is gone, no answer is read
    });
    saveBeforeLeaving();
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (late && init?.method === "PUT") {
        const [lateInput, lateInit] = late;
        late = null;
        expect((await serve(lateInput, lateInit)).status).toBe(200);
      }
      return serve(input, init);
    });
    await syncStoreWithRemoteAfterAuth();
    expect(store().folderConflict).toBe(false);
    expect(store().saveStatus).toBe("saved");
    expect(await accountName()).toBe("Beim Verlassen unterwegs");
  });
});

describe("only a confirmed write counts as saved", () => {
  it("offline: not saved; once back online the entry reaches the unchanged account", async () => {
    await openTab();
    type("Offline erfasst");
    network = "down";
    await persistStoreChanges();
    expect(store().saveStatus).toBe("error");
    network = "up";
    await persistStoreChanges();
    expect(await accountName()).toBe("Offline erfasst");
    expect(store().saveStatus).toBe("saved");
  });

  it("a failed read writes nothing", async () => {
    await elsewhere("Im Konto");
    network = "read_fails";
    await syncStoreWithRemoteAfterAuth();
    type("Ohne Lesen");
    await persistStoreChanges();
    expect(writes).toBe(0);
    expect(store().saveStatus).toBe("error");
    expect(await accountName()).toBe("Im Konto");
  });

  it("while leaving, saved only after the answer; an outdated tab learns of the conflict", async () => {
    await openTab();
    type("Beim Verlassen");
    useAmanahStore.setState({ saveStatus: "saving" });
    saveBeforeLeaving();
    expect(store().saveStatus).toBe("saving");
    await vi.waitFor(() => expect(store().saveStatus).toBe("saved"));
    expect(await accountName()).toBe("Beim Verlassen");

    await elsewhere("Neuer im Konto");
    type("Veraltet beim Verlassen");
    useAmanahStore.setState({ saveStatus: "saving" });
    saveBeforeLeaving();
    await vi.waitFor(() => expect(store().folderConflict).toBe(true));
    expect(await accountName()).toBe("Neuer im Konto");
    expect(tabName()).toBe("Veraltet beim Verlassen");
  });

  it("a write that arrived without its answer is recognised as this tab's own", async () => {
    await openTab();
    type("Angekommen, Antwort verloren");
    vi.mocked(fetch).mockImplementationOnce(async (input, init) => {
      await serve(input, init);
      throw new TypeError("answer lost");
    });
    await persistStoreChanges();
    expect(store().saveStatus).toBe("error");
    await syncStoreWithRemoteAfterAuth();
    expect(store().folderConflict).toBe(false);
    type("Weiter");
    await persistStoreChanges();
    expect(await accountName()).toBe("Weiter");
  });
});

describe("file import and guided entry (both use importOwnData)", () => {
  it("reports saved only after the account confirmed", async () => {
    await openTab();
    await expect(importOwnData(named("Aus der Datei", pickDataFields(store())))).resolves.toBe("saved");
    expect(await accountName()).toBe("Aus der Datei");
  });

  it("into an outdated tab: not saved, the account keeps its newer state, the entries stay", async () => {
    await openTab();
    await elsewhere("Neuer im Konto");
    await expect(importOwnData(named("Aus der Datei", pickDataFields(store())))).resolves.toBe("unsaved");
    expect(await accountName()).toBe("Neuer im Konto");
    expect(tabName()).toBe("Aus der Datei");
    expect(store().folderConflict).toBe(true);
  });

  it("offline: not saved, and the time of the last save does not move", async () => {
    await openTab();
    const before = store().lastSaved;
    network = "down";
    await expect(importOwnData(named("Offline eingelesen", pickDataFields(store())))).resolves.toBe("unsaved");
    expect(store().lastSaved).toBe(before);
    expect(tabName()).toBe("Offline eingelesen");
  });
});

describe("after deleting the folder here", () => {
  it("importing the backup of the deleted state writes it again", async () => {
    await openTab("Aus der Sicherung");
    const backup = pickDataFields(store());
    await resetAmanahStore();
    expect(await server().getAmanahData(session.userId)).toBeNull();
    writes = 0;
    await expect(importOwnData(backup)).resolves.toBe("saved");
    expect(writes).toBe(1);
    expect(await accountName()).toBe("Aus der Sicherung");
  });
});

describe("overtaken, failed and rolled back writes", () => {
  it("a leaving write that a later confirmed save overtook is no conflict", async () => {
    await openTab();
    type("Erster");
    let held: (() => Promise<void>) | null = null;
    vi.mocked(fetch).mockImplementationOnce((input, init) => new Promise<Response>((resolve) => (held = async () => resolve(await serve(input, init)))));
    saveBeforeLeaving();
    type("Zweiter");
    await persistStoreChanges();
    await held!();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store().folderConflict).toBe(false);
    expect(await accountName()).toBe("Zweiter");
  });

  it("a leaving write that fails while the page stays is reported, not left as 'saving'", async () => {
    await openTab();
    type("Ohne Netz versteckt");
    useAmanahStore.setState({ saveStatus: "saving" });
    network = "down";
    saveBeforeLeaving();
    await vi.waitFor(() => expect(store().saveStatus).toBe("error"));
    network = "up";
    await persistStoreChanges();
    expect(await accountName()).toBe("Ohne Netz versteckt");
  });

  it("attempts of an offline browser do not push the stored write out of the list", async () => {
    await openTab();
    type("Angekommen");
    vi.mocked(fetch).mockImplementationOnce(async (input, init) => {
      await serve(input, init);
      throw new TypeError("answer lost");
    });
    await persistStoreChanges();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    for (let i = 0; i < 130; i++) {
      type(`Offline ${i}`);
      await persistStoreChanges();
    }
    online.mockRestore();
    await persistStoreChanges();
    expect(store().folderConflict).toBe(false);
    expect(await accountName()).toBe("Offline 129");
  });

  it("against a server that names no revision there is nothing to compare", async () => {
    await openTab();
    type("Offen");
    network = "down";
    await persistStoreChanges();
    network = "up";
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const response = await serve(input, init);
      if (init?.method) return response;
      const older = (await response.json()) as Record<string, unknown>;
      delete older.revision;
      delete older.writeId;
      return Response.json(older);
    });
    await syncStoreWithRemoteAfterAuth();
    expect(store().folderConflict).toBe(false);
  });

  it("after restoring a version nothing counts as already stored", async () => {
    await openTab("Vor der Wiederherstellung");
    await elsewhere("Wiederhergestellt");
    adoptAccountRevision((await server().getAmanahFolder(session.userId)).head.revision);
    writes = 0;
    await persistStoreChanges();
    expect(writes).toBe(1);
  });
});

describe("account without Plus: some sections exist only in the tab", () => {
  const asset = (description: string) => ({ id: "a1", type: "bank" as const, description });
  const letter = "Nur in diesem Tab";
  async function openFreeTab() {
    vi.stubEnv("AMANAH_BILLING_ENFORCE", "true");
    vi.stubEnv("AMANAH_PLUS_LAUNCH_AT", "2000-01-01T00:00:00Z");
    await server().saveAmanahData(session.userId, { ...named("Gratis"), assets: [asset("Konto")] });
    await syncStoreWithRemoteAfterAuth();
    useAmanahStore.setState({ familyMessage: { ...store().familyMessage, familyLetter: letter } });
    await persistStoreChanges();
    expect(store().saveStatus).toBe("partial");
  }

  it("a folder deleted elsewhere stays deleted; only the tab's own sections remain", async () => {
    await openFreeTab();
    await server().deleteAmanahData(session.userId);
    writes = 0;
    await syncStoreWithRemoteAfterAuth();
    expect(writes).toBe(0);
    expect(await server().getAmanahData(session.userId)).toBeNull();
    expect(tabName()).toBe("");
    expect(store().assets).toEqual([]);
    expect(store().familyMessage.familyLetter).toBe(letter);
    expect(store().saveStatus).toBe("partial");
  });

  it("a section emptied elsewhere is not filled again from an older tab", async () => {
    await openFreeTab();
    await server().saveAmanahData(session.userId, { ...(await server().getAmanahData(session.userId))!, assets: [] });
    await syncStoreWithRemoteAfterAuth();
    expect(store().assets).toEqual([]);
    expect((await server().getAmanahData(session.userId))!.assets).toEqual([]);
    expect(store().familyMessage.familyLetter).toBe(letter);
  });

  it("taking over the account state replaces the stored sections and says that not all is saved", async () => {
    await openFreeTab();
    await server().deleteAmanahData(session.userId);
    type("Veraltet");
    await persistStoreChanges();
    expect(store().folderConflict).toBe(true);
    expect(await takeAccountState()).toBe(true);
    expect(tabName()).toBe("");
    expect(store().assets).toEqual([]);
    expect(store().familyMessage.familyLetter).toBe(letter);
    expect(store().saveStatus).toBe("partial");
  });
});

describe("existing accounts and deletion elsewhere", () => {
  it("a working copy without a remembered base does not replace a differing folder if it holds unsent entries", async () => {
    await openTab();
    type("Nie gesendet");
    network = "down";
    await persistStoreChanges();
    sessionStorage.removeItem("amanah-folder-base"); // a copy from before this version
    network = "up";
    await elsewhere("Neuer im Konto");
    await syncStoreWithRemoteAfterAuth();
    expect(await accountName()).toBe("Neuer im Konto");
    expect(tabName()).toBe("Nie gesendet");
  });

  it("a folder deleted elsewhere is not uploaded again from the working copy", async () => {
    await openTab("Wird gelöscht");
    await server().deleteAmanahData(session.userId);
    writes = 0;
    await syncStoreWithRemoteAfterAuth();
    expect(writes).toBe(0);
    expect(await server().getAmanahData(session.userId)).toBeNull();
    expect(tabName()).toBe("");
  });
});

describe("K1: typed text in a guarded field is not saved yet", () => {
  it("the status says so until the field is stored", () => {
    useAmanahStore.setState({ saveStatus: "saved", lastSaved: new Date().toISOString() });
    let stored = "";
    render(
      <I18nProvider>
        <SaveStatusIndicator />
        <GuardedTextarea aria-label="Feld" value={stored} onSave={(v: string) => (stored = v)} />
      </I18nProvider>,
    );
    expect(screen.queryByText("Noch nicht gespeichert")).toBeNull();
    fireEvent.change(screen.getByLabelText("Feld"), { target: { value: "angefangen" } });
    expect(screen.getByText("Noch nicht gespeichert")).toBeTruthy();
    expect(screen.queryByText("Gespeichert")).toBeNull();
  });
});
