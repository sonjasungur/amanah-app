import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StorageControls } from "@/components/storage/storage-controls";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { createEmergencyExportBundle, createExportBundle } from "@/lib/domain/schema";
import { I18nProvider } from "@/lib/i18n/context";
import { ApiStorageProvider } from "@/lib/storage/api-storage-provider";
import { loadAmanahData, parseImportJson, saveAmanahData } from "@/lib/storage/amanah-storage";
import { syncStoreWithRemoteAfterAuth } from "@/lib/storage/store-sync";
import { useAmanahStore } from "@/lib/store/use-amanah-store";

let user = "u-1";
vi.mock("@/lib/auth/config", () => ({ getStorageMode: () => "api", getAuthMode: () => "api" }));
vi.mock("@/lib/auth/api-auth-provider", () => ({ hasAuthSession: () => true, sessionUserId: () => user }));
vi.mock("@/lib/storage/amanah-storage", async (original) => ({
  ...(await original<typeof import("@/lib/storage/amanah-storage")>()),
  saveAmanahData: vi.fn(async () => undefined),
  loadAmanahData: vi.fn(),
  lastFolderWriteScope: () => "full",
}));

const show = () =>
  render(
    <I18nProvider>
      <StorageControls />
    </I18nProvider>
  );

afterEach(() => {
  cleanup();
  vi.mocked(saveAmanahData).mockClear();
  vi.unstubAllGlobals();
  useAmanahStore.setState({ ...defaultAmanahData, folderProblem: null, saveStatus: "idle" });
});

describe("writes around the account folder read", () => {
  it("a refused read (401) is a failure, not an empty folder", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(new ApiStorageProvider().load()).rejects.toThrow();
  });

  it("offers neither export nor import before the folder is read", () => {
    user = "u-unread";
    show();
    expect(screen.queryByTestId("storage-controls")).toBeNull();
  });

  it("an imported file reaches the account without a further change", async () => {
    user = "u-import";
    vi.stubGlobal("alert", vi.fn());
    vi.stubGlobal("confirm", vi.fn(() => true));
    vi.mocked(loadAmanahData).mockResolvedValueOnce(defaultAmanahData);
    await act(() => syncStoreWithRemoteAfterAuth());
    const { container } = show();
    const bundle = createExportBundle({ ...defaultAmanahData, emergencyCard: { ...defaultAmanahData.emergencyCard, allergies: "Penicillin" } });
    const file = new File([JSON.stringify(bundle)], "ordner.json", { type: "application/json" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await waitFor(() => expect(saveAmanahData).toHaveBeenCalled(), { timeout: 3_000 });
    expect(vi.mocked(saveAmanahData).mock.calls.at(-1)![0].emergencyCard.allergies).toBe("Penicillin");
  });

  it("without the person's consent nothing is replaced or sent", async () => {
    user = "u-declined";
    vi.stubGlobal("alert", vi.fn());
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    vi.mocked(loadAmanahData).mockResolvedValueOnce(defaultAmanahData);
    await act(() => syncStoreWithRemoteAfterAuth());
    const { container } = show();
    const bundle = createExportBundle({ ...defaultAmanahData, emergencyCard: { ...defaultAmanahData.emergencyCard, allergies: "Penicillin" } });
    const file = new File([JSON.stringify(bundle)], "ordner.json", { type: "application/json" });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await waitFor(() => expect(ask).toHaveBeenCalled(), { timeout: 3_000 });
    expect(useAmanahStore.getState().emergencyCard.allergies).toBe("");
    expect(saveAmanahData).not.toHaveBeenCalled();
  });

  it("refuses an excerpt and a foreign file, which would empty the folder", () => {
    expect(parseImportJson(createEmergencyExportBundle(defaultAmanahData)).success).toBe(false);
    expect(parseImportJson({ name: "package", version: "1.0.0" }).success).toBe(false);
    expect(parseImportJson(createExportBundle(defaultAmanahData)).success).toBe(true);
  });
});
