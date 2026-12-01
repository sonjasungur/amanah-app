/**
 * Fable review of Strang B, follow-up 2 (section 8): R2 typing a secret character by character,
 * stricter print check, N15–N18.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { serveUnreviewed } from "./unreviewed-fetch";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import { looksSecret, printSafe } from "@/lib/validation/secret-guard";
import { buildJanazah } from "@/lib/documents/model";
import { buildPackage } from "@/lib/vorsorge/emergency-package";
import { donationSummary } from "@/lib/vorsorge/estate";
import { deriveBurialDecision } from "@/lib/vorsorge/burial-decision";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/ghusl-kafan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Like userEvent.type: focus, then one change per typed character (user-event is not installed here). */
function typeChars(el: HTMLElement, text: string) {
  act(() => {
    fireEvent.focus(el);
  });
  for (let i = 1; i <= text.length; i++) {
    act(() => {
      fireEvent.change(el, { target: { value: text.slice(0, i) } });
    });
  }
  act(() => {
    fireEvent.blur(el);
  });
}

const EXAMPLES = ["Tresor PIN 4711", "Karte 4111 1111 1111 1111", "DE89 3704 0044 0532 0130 00", "Passwort: Xy7!abc9"];

describe("R2: a secret typed character by character is never stored", () => {
  it.each(EXAMPLES)("example %#", async (secret) => {
    const d = fresh();
    d.ghuslKafan = { ...d.ghuslKafan, notes: "Bitte ruhig" };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const { GhuslKafanEditor } = await import("@/components/vorsorge/ghusl-kafan-editor");
    render(<GhuslKafanEditor />);
    // Into an empty field and into a field that already holds text.
    typeChars(screen.getByTestId("ghusl-notes"), secret);
    typeChars(screen.getByTestId("ghusl-kafan-notes"), `Bitte ruhig ${secret}`);
    const g = useAmanahStore.getState().ghuslKafan;
    expect(g.wishes?.ghuslNotes ?? "").toBe("");
    expect(g.notes).toBe("Bitte ruhig");
    const printed = JSON.stringify(buildJanazah(useAmanahStore.getState()));
    for (const part of ["471", "4111", "3704", "Xy7"]) expect(printed.includes(part), "printed part").toBe(false);
  });
});

describe("Print: beginnings of secrets are withheld; phone numbers are not", () => {
  // Owner order 01.12.2026: "sicher" and "verdacht" are both withheld in print (IBAN beginning, card form, "…-Code").
  // Fable S6: a "verdacht" hit replaces only its own part, a "sicher" hit the whole text.
  it.each(["Tresor PIN 471", "Karte 4111 1111 1111 111", "DE89 3704 0044 05", "Tresor-Code 8877", "Passwort: Sonne123"])("withholds case %#", (t) => {
    const out = printSafe(t) ?? "";
    expect(out === SECRET_WITHHELD || out.includes("[nicht ausgegeben]"), "withheld").toBe(true);
    for (const part of ["471", "4111", "3704", "8877", "Sonne123"]) expect(out.includes(part), "printed part").toBe(false);
  });

  it("N17: phone numbers in contact notes are allowed (also Luhn-valid ones)", () => {
    for (const t of ["Bestatter Yilmaz 0711 1234567", "Imam +49 170 12345678", "Tel. 0049 711 123456789", "Büro 0711 4111 1111 1111"]) expect(looksSecret(t), "phone case").toBe(false);
    expect(looksSecret("PIN 0711 1234567")).toBe(true);
  });

  it("Janazah document and emergency package withhold a stored partial secret", () => {
    const d = fresh();
    d.janazahWishes = { ...d.janazahWishes, additionalContacts: "Tresor PIN 471", messageToFamily: "DE89 3704 0044 05" };
    d.ghuslKafan = { ...d.ghuslKafan, notes: "Tresor-Code 8877" };
    d.janazahWishes.burial = { ...deriveBurialDecision(d), notes: "Karte 4111 1111 1111 111" };
    const doc = JSON.stringify(buildJanazah(d));
    const pkg = JSON.stringify(buildPackage(d, new Set(["janazah"]), new Set()));
    for (const out of [doc, pkg]) for (const part of ["471", "3704", "8877", "4111"]) expect(out.includes(part), "printed part").toBe(false);
    expect(doc).toContain(SECRET_WITHHELD);
  });
});

describe("N15, N16, N18", () => {
  it("N15: the verifier is printed with the current contact name", () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina K.", relation: "Schwester" }];
    d.sadaqaJariya = { ...d.sadaqaJariya, personToVerify: "Amina", personToVerifyId: "p1" };
    expect(donationSummary(d)).toContain("Prüfen soll: Amina K.");
    d.familyMembers = [];
    expect(donationSummary(d)).toContain("Prüfen soll: Amina");
  });

  it("N16: the Barzakh note does not promise a printout", async () => {
    const d = fresh();
    d.barzakhPlan = { ...d.barzakhPlan, peopleToContact: "Nachbar Ali" };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { SingleLegacyText } = await import("@/components/vorsorge/estate-summary");
    render(<SingleLegacyText section="barzakhPlan" field="peopleToContact" label="Barzakh: Kontaktpersonen" movedTo={{ label: "Janazah", href: "/dashboard/janazah" }} testId="x" />);
    expect(screen.getByTestId("x").textContent).not.toContain("Ausdruck");
  });

  it("N18: a stored 'Muslimisches Grabfeld verfügbar' is shown and can be unticked", async () => {
    const d = fresh();
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "germany" }, criteria: ["costs", "muslim_graveyard"], firstConfirmed: true };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const { BurialDecisionEditor } = await import("@/components/vorsorge/burial-decision-editor");
    render(<BurialDecisionEditor />);
    const box = screen.getByTestId("burial-criteria-muslim_graveyard") as HTMLInputElement;
    expect(box.checked).toBe(true);
    act(() => {
      fireEvent.click(box);
    });
    expect(useAmanahStore.getState().janazahWishes.burial!.criteria).toEqual(["costs"]);
    expect(screen.queryByTestId("burial-criteria-muslim_graveyard")).toBeNull();
  });
});
