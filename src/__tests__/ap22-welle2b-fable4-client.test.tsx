/**
 * Fable review 4, client side: S3 (saving without leaving the field), S4 (refused fields named,
 * import and merge without the marked parts, hint before the account export).
 * Synthetic data only; test names and messages never contain a value.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { I18nProvider } from "@/lib/i18n/context";
import { createExportBundle } from "@/lib/domain/schema";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { useSecretFindings } from "@/lib/storage/secret-findings";
import { ApiStorageProvider } from "@/lib/storage/api-storage-provider";
import { SaveFailedError } from "@/lib/storage/types";
import { findingLabel, sicherFindings, withoutMarked } from "@/lib/validation/secret-scan";
import { GuardedTextarea, LEAVE_WITH_REFUSED_MESSAGE } from "@/components/vorsorge/guarded-text";
import { withoutStartedSecret } from "@/lib/validation/secret-guard";
import { SecretFindingsNotice } from "@/components/storage/secret-findings-notice";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/einstellungen", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/auth/api-auth-provider", async (orig) => ({ ...(await orig<typeof import("@/lib/auth/api-auth-provider")>()), hasAuthSession: () => true }));

const PIN = "Tresor PIN 4711";
const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);

function field(onSave: (v: string) => void, value = "") {
  const view = render(<GuardedTextarea value={value} onSave={onSave} testId="f" />);
  return { view, el: screen.getByTestId("f") as HTMLTextAreaElement };
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
}

afterEach(() => {
  cleanup();
  setHidden(false);
  vi.restoreAllMocks();
});

describe("S3: a typed text is saved without leaving the field, only after the check", () => {
  it("saves when the page is hidden", () => {
    const onSave = vi.fn();
    const { el } = field(onSave);
    fireEvent.change(el, { target: { value: "Bitte Imam anrufen" } });
    expect(onSave).not.toHaveBeenCalled(); // no saving on every key
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(onSave).toHaveBeenCalledWith("Bitte Imam anrufen");
  });

  it("saves on pagehide and when the field goes away (navigation in the app), once", () => {
    const onSave = vi.fn();
    const a = field(onSave);
    fireEvent.change(a.el, { target: { value: "Text A" } });
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(onSave).toHaveBeenCalledWith("Text A");
    cleanup();
    const onSave2 = vi.fn();
    const b = field(onSave2);
    fireEvent.change(b.el, { target: { value: "Text B" } });
    b.view.unmount();
    expect(onSave2).toHaveBeenCalledTimes(1);
    expect(onSave2).toHaveBeenCalledWith("Text B");
  });

  it("beforeunload saves a harmless change and does not ask", () => {
    const onSave = vi.fn();
    const { el } = field(onSave);
    fireEvent.change(el, { target: { value: "Harmlos" } });
    const ev = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(onSave).toHaveBeenCalledWith("Harmlos");
    expect(ev.defaultPrevented).toBe(false);
  });

  it("a refused change is never saved on leaving; the browser asks first, links in the app ask too", () => {
    const onSave = vi.fn();
    const { el, view } = field(onSave);
    const link = document.createElement("a");
    link.href = "/dashboard/andere-seite";
    document.body.appendChild(link);
    fireEvent.change(el, { target: { value: PIN } });
    fireEvent.blur(el);
    const ev = new Event("beforeunload", { cancelable: true });
    act(() => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    act(() => void window.dispatchEvent(new Event("pagehide")));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(fireEvent.click(link)).toBe(false); // navigation stopped
    expect(confirm).toHaveBeenCalledWith(LEAVE_WITH_REFUSED_MESSAGE);
    view.unmount();
    expect(onSave).not.toHaveBeenCalled();
    link.remove();
  });
});

describe("Fable review 5, U2: no beginning of a number stays stored", () => {
  /** The real component with a parent that stores like the folder does. */
  function Stored({ initial, log }: { initial: string; log: string[] }) {
    const [value, setValue] = useState(initial);
    return (
      <GuardedTextarea
        value={value}
        onSave={(v) => {
          log.push(v);
          setValue(v);
        }}
        testId="f"
      />
    );
  }
  const stored = (log: string[], initial: string) => (log.length ? log[log.length - 1] : initial);
  const hide = () => {
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    setHidden(false);
  };

  it("'Tresor PIN 47' → tab switch → '…4711': the stored value is the value before editing; the text stays, refused", () => {
    const log: string[] = [];
    render(<Stored initial="Notiz" log={log} />);
    const el = screen.getByTestId("f") as HTMLTextAreaElement;
    fireEvent.change(el, { target: { value: "Tresor PIN 47" } });
    hide();
    expect(stored(log, "Notiz"), "harmless intermediate state saved").toBe("Tresor PIN 47");
    fireEvent.change(el, { target: { value: "Tresor PIN 4711" } });
    fireEvent.blur(el);
    expect(stored(log, "Notiz")).toBe("Notiz");
    expect((screen.getByTestId("f") as HTMLTextAreaElement).value).toBe("Tresor PIN 4711");
    expect(screen.getByTestId("guarded-text-blocked").textContent).toContain("Nicht gespeichert");
    expect(screen.getByTestId("guarded-text-save-without")).toBeTruthy();
    fireEvent.click(screen.getByTestId("guarded-text-save-without"));
    expect(stored(log, "Notiz")).toBe("Tresor [entfernt]");
  });

  it("the same on tab switch twice: the refused state is never saved, the start comes back", () => {
    const log: string[] = [];
    render(<Stored initial="" log={log} />);
    const el = screen.getByTestId("f") as HTMLTextAreaElement;
    fireEvent.change(el, { target: { value: "Tresor PIN 47" } });
    hide();
    fireEvent.change(el, { target: { value: "Tresor PIN 4711" } });
    hide();
    expect(stored(log, "")).toBe("");
    expect(log.some((v) => v.includes("4711"))).toBe(false);
    expect((screen.getByTestId("f") as HTMLTextAreaElement).value).toBe("Tresor PIN 4711");
  });

  it.each(["Karte 4111 1111 1111 111", "TR33 0006 1005 1978 6457 84"])("a suspicious beginning %# is not saved on a tab switch", (text) => {
    const log: string[] = [];
    render(<Stored initial="" log={log} />);
    fireEvent.change(screen.getByTestId("f"), { target: { value: text } });
    hide();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(log).toEqual([]);
  });
});

describe("S4: refused fields are named; import and merge offer to go on without the marked parts", () => {
  beforeEach(() => {
    useAmanahStore.getState().importData(fresh());
    useSecretFindings.getState().clear();
  });

  it("a 422 answer names section, field and kind, never the value", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Nicht gespeichert.", code: "secret_detected", findings: [{ path: "documents[0].location", art: "pin" }] }), { status: 422 }),
    );
    const err = await new ApiStorageProvider().save(fresh()).catch((e) => e);
    expect(err).toBeInstanceOf(SaveFailedError);
    expect(err.message).toContain("Dokumente, Eintrag 1, Feld „location“ (PIN)");
    expect(err.message.includes("4711")).toBe(false);
    expect(err.findings).toEqual([{ path: "documents[0].location", art: "pin" }]);
  });

  it("the notice lists the fields and takes everything else without the marked part", () => {
    const d = fresh();
    d.ghuslKafan = { ...d.ghuslKafan, notes: `${PIN} und weißes Tuch` };
    useAmanahStore.getState().importData(d);
    useSecretFindings.getState().set([{ path: "ghuslKafan.notes", art: "pin" }]);
    render(<SecretFindingsNotice />);
    expect(screen.getByTestId("secret-findings-list").textContent).toContain("Ghusl und Kafan, Feld „notes“ (PIN)");
    expect(screen.getByTestId("secret-findings-notice").textContent?.includes("4711")).toBe(false);
    fireEvent.click(screen.getByTestId("secret-findings-remove"));
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Tresor [entfernt] und weißes Tuch");
    expect(useAmanahStore.getState().saveStatus).toBe("saving");
  });

  it("merging local old data: the refused save shows the notice (store-sync sets the fields)", async () => {
    const { flushPendingSave } = await import("@/lib/storage/store-sync");
    expect(typeof flushPendingSave).toBe("function");
    useSecretFindings.getState().set([{ path: "assets[0].locationHint", art: "iban" }]);
    render(<SecretFindingsNotice />);
    expect(screen.getByTestId("secret-findings-list").textContent).toContain("Vermögen, Eintrag 1");
  });

  it("re-importing the own export: findings shown, taken without the marked parts instead of failing", async () => {
    const d = fresh();
    d.documents = [{ id: "doc1", type: "other", title: "Testament", location: `Ordner, ${PIN}` } as unknown as AmanahOrdnerData["documents"][number]];
    const bundle = createExportBundle(d);
    const findings = sicherFindings(bundle.data as unknown as Record<string, unknown>);
    expect(findings).toEqual([{ path: "documents[0].location", art: "pin" }]);
    expect(findingLabel(findings[0])).toBe("Dokumente, Eintrag 1, Feld „location“ (PIN)");
    const cleaned = withoutMarked(bundle.data, findings);
    expect(cleaned.documents[0].location).toBe("Ordner, Tresor [entfernt]");
    expect(bundle.data.documents[0].location).toBe(`Ordner, ${PIN}`); // the file itself is not changed

    const { StorageControls } = await import("@/components/storage/storage-controls");
    const alert = vi.spyOn(window, "alert").mockImplementation(() => undefined);
    vi.spyOn(window, "confirm").mockReturnValue(true); // the import asks first
    render(
      <I18nProvider>
        <StorageControls />
      </I18nProvider>,
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([JSON.stringify(bundle)], "sicherung.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId("import-secret-findings")).toBeTruthy());
    expect(screen.getByTestId("import-secret-findings").textContent?.includes("4711")).toBe(false);
    fireEvent.click(screen.getByTestId("import-without-marked"));
    expect(useAmanahStore.getState().documents[0].location).toBe("Ordner, Tresor [entfernt]");
    await waitFor(() => expect(alert).toHaveBeenCalled()); // only after the save is answered
  });

  it("the account export shows the hint on old entries before downloading", async () => {
    const { AccountControls } = await import("@/components/storage/account-controls");
    render(<AccountControls />);
    expect(screen.getByTestId("account-export-hint").textContent).toContain("auch ältere Einträge");
  });
});

describe("Fable review 6, N32: a backup with old values in date fields", () => {
  beforeEach(() => {
    useAmanahStore.getState().importData(fresh());
    useSecretFindings.getState().clear();
  });

  async function importBackup(birthDate: string) {
    const d = fresh();
    d.emergencyCard = { ...d.emergencyCard, birthDate };
    const bundle = createExportBundle(d);
    const { StorageControls } = await import("@/components/storage/storage-controls");
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    vi.spyOn(window, "confirm").mockReturnValue(true); // the import asks first
    render(
      <I18nProvider>
        <StorageControls />
      </I18nProvider>,
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(bundle)], "sicherung.json", { type: "application/json" })] } });
    await waitFor(() => expect(screen.getByTestId("import-date-findings")).toBeTruthy());
  }

  it("is listed and can be taken as it is", async () => {
    await importBackup("ca. 1950");
    expect(screen.getByTestId("import-date-findings").textContent).toContain("Notfallkarte, Feld „birthDate“");
    fireEvent.click(screen.getByTestId("import-as-is"));
    expect(useAmanahStore.getState().emergencyCard.birthDate).toBe("ca. 1950");
  });

  it("'without marked parts' empties such a date field", async () => {
    await importBackup("12.03.85");
    fireEvent.click(screen.getByTestId("import-without-marked"));
    expect(useAmanahStore.getState().emergencyCard.birthDate).toBe("");
  });
});

describe("Fable review 6, V1: a saved beginning of a number is cut out, whatever the order of events", () => {
  function Stored({ initial, log }: { initial: string; log: string[] }) {
    const [value, setValue] = useState(initial);
    return (
      <GuardedTextarea
        value={value}
        onSave={(v) => {
          log.push(v);
          setValue(v);
        }}
        testId="f"
      />
    );
  }
  const last = (log: string[], initial: string) => (log.length ? log[log.length - 1] : initial);
  /** What a browser does on a tab or window switch: blur on the field first, then visibilitychange. */
  const switchTab = (el: HTMLElement) => {
    fireEvent.blur(el);
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    setHidden(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    fireEvent.focus(el);
  };

  it.each([
    ["Tresor PIN 47", "Tresor PIN 4711", "Tresor "],
    ["Karte 4111 1111 1111 111", "Karte 4111 1111 1111 1111", "Karte "],
    ["Tresor PIN 47 im Keller", "Tresor PIN 4711 im Keller", "Tresor  im Keller"],
  ])("case %#: blur → visibilitychange → completed → the stored text loses exactly the beginning", (partial, full, expected) => {
    const log: string[] = [];
    render(<Stored initial="" log={log} />);
    const el = screen.getByTestId("f") as HTMLTextAreaElement;
    fireEvent.change(el, { target: { value: partial } });
    switchTab(el);
    expect(last(log, ""), "beginning saved on blur").toBe(partial);
    fireEvent.change(el, { target: { value: full } });
    fireEvent.blur(el);
    expect(last(log, "")).toBe(expected);
    expect((screen.getByTestId("f") as HTMLTextAreaElement).value).toBe(full);
    expect(screen.getByTestId("guarded-text-blocked").textContent).toContain("Nicht gespeichert");
    expect(screen.getByTestId("guarded-text-trimmed").textContent).toContain("Nummernanfang entfernt");
  });

  it("also when the completion is refused on the next tab switch, not on blur", () => {
    const log: string[] = [];
    render(<Stored initial="" log={log} />);
    const el = screen.getByTestId("f") as HTMLTextAreaElement;
    fireEvent.change(el, { target: { value: "Karte 4111 1111 1111 111" } });
    switchTab(el);
    fireEvent.change(el, { target: { value: "Karte 4111 1111 1111 1111" } });
    setHidden(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(last(log, "")).toBe("Karte ");
    expect(log.some((v) => v.includes("4111 1111 1111 1111"))).toBe(false);
  });

  it("an old stored secret is not changed; a harmless stored word stays", () => {
    expect(withoutStartedSecret("PIN 4711", "PIN 4711 bitte")).toBe("PIN 4711");
    expect(withoutStartedSecret("PIN liegt im Tresor", "PIN 4711 liegt im Tresor")).toBe("PIN liegt im Tresor");
    expect(withoutStartedSecret("Bitte anrufen", "Bitte anrufen, PIN 4711")).toBe("Bitte anrufen");
  });
});
