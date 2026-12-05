import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { FolderProblemGate } from "@/components/dashboard/folder-problem-gate";
import { BookmarkButton } from "@/components/islamic-knowledge/bookmark-button";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { I18nProvider } from "@/lib/i18n/context";
import { loadAmanahData } from "@/lib/storage/amanah-storage";
import { syncStoreWithRemoteAfterAuth } from "@/lib/storage/store-sync";
import { useAmanahStore } from "@/lib/store/use-amanah-store";

let path = "/dashboard/notfallkarte";
let user = "u-1";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
vi.mock("@/lib/auth/config", () => ({ getStorageMode: () => "api", getAuthMode: () => "api" }));
vi.mock("@/lib/auth/api-auth-provider", () => ({ hasAuthSession: () => true, sessionUserId: () => user }));
vi.mock("@/lib/storage/amanah-storage", () => ({
  saveAmanahData: vi.fn(async () => undefined),
  loadAmanahData: vi.fn(),
  lastFolderWriteScope: () => "full",
  lastFolderHead: () => ({ revision: "r1", writeId: null }),
  clearAmanahData: vi.fn(),
}));

const show = () =>
  render(
    <I18nProvider>
      <FolderProblemGate>
        <input aria-label="Formular" />
      </FolderProblemGate>
      <BookmarkButton slug="artikel" />
    </I18nProvider>
  );
const bookmark = () => screen.getByTestId("article-bookmark") as HTMLButtonElement;

function slowRead() {
  let arrive!: () => void;
  vi.mocked(loadAmanahData).mockImplementationOnce(() => new Promise((resolve) => (arrive = () => resolve(defaultAmanahData))));
  return () => arrive();
}

afterEach(() => {
  cleanup();
  useAmanahStore.setState({ ...defaultAmanahData, folderProblem: null, saveStatus: "idle" });
  path = "/dashboard/notfallkarte";
});

describe("input before the account folder is read", () => {
  it("offers neither a form nor a bookmark until the folder arrived", async () => {
    user = "u-slow";
    show();
    expect(screen.queryByLabelText("Formular")).toBeNull();
    expect(screen.getByTestId("folder-loading")).toBeTruthy();
    expect(bookmark().disabled).toBe(true);
    const arrive = slowRead();
    let read!: Promise<void>;
    act(() => void (read = syncStoreWithRemoteAfterAuth()));
    expect(screen.queryByLabelText("Formular")).toBeNull();
    await act(async () => {
      arrive();
      await read;
    });
    expect(screen.getByLabelText("Formular")).toBeTruthy();
    expect(bookmark().disabled).toBe(false);
  });

  it("keeps the settings reachable meanwhile", () => {
    user = "u-settings";
    path = "/dashboard/einstellungen";
    show();
    expect(screen.getByLabelText("Formular")).toBeTruthy();
    expect(screen.queryByTestId("folder-loading")).toBeNull();
  });

  it("a failed read shows the problem, not the loading state, and no bookmark change", async () => {
    user = "u-failed";
    vi.mocked(loadAmanahData).mockRejectedValueOnce(new Error("offline"));
    show();
    await act(async () => {
      await syncStoreWithRemoteAfterAuth();
    });
    expect(screen.getByTestId("folder-problem")).toBeTruthy();
    expect(screen.queryByTestId("folder-loading")).toBeNull();
    expect(screen.queryByLabelText("Formular")).toBeNull();
    expect(bookmark().disabled).toBe(true);
  });
});
