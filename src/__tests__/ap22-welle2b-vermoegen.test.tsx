/**
 * AP22 Welle 2 Teil B, Punkt 3: Vermögen, Schulden und Amanah zentral (EA-16, D-13–D-16, EA-15.2).
 * Separate stored sections (assets free, debts Plus), structured fields, no secrets, other areas read
 * the central place, old texts stay.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { migrateRawData, normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData, AssetEntry, DebtAmanahItem } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { I18nProvider } from "@/lib/i18n/context";
import { FREE_ACCOUNT_SECTIONS } from "@/lib/billing/plan-matrix";
import { freeSectionsOf } from "@/lib/server/folder-access";
import { sanitizeAssets } from "@/lib/testament/asset-labels";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import {
  centralObligationRows,
  debtDetail,
  donationSummary,
  legacyDebtTexts,
  legacyDonationTexts,
  normalizeDebts,
  openObligations,
  parseAmount,
  profileAssetHints,
} from "@/lib/vorsorge/estate";
import { buildErbprofil, buildJanazah, buildSchulden, buildVermoegen } from "@/lib/documents/model";
import { buildPackage } from "@/lib/vorsorge/emergency-package";
import { buildReadableEmergencySections } from "@/lib/export/readable-emergency-export";
import { applyConfirmedUpdates } from "@/lib/guided-flow/apply-confirmed-updates";
import { getQuestionById } from "@/lib/guided-flow/question-plan";
import { getJanazahSections } from "@/lib/modules/janazah-sections";
import { janazahStructured } from "@/lib/vorsorge/janazah-wishes";
import { barzakhFields, inheritanceFields } from "@/lib/modules/fields";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/schulden-amanah", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);

function folder(): AmanahOrdnerData {
  const d = fresh();
  d.familyMembers = [{ id: "p1", name: "Yusuf", relation: "Bruder" }];
  d.assets = [{ id: "a1", type: "real_estate", description: "Wohnung Stuttgart", approximateValue: "ca. 200.000", notes: "vermietet", locationHint: "Ordner blau" }];
  d.debtsAmanah = [
    { id: "d1", type: "debt_owed", description: "Darlehen von Yusuf, 2.000 €, seit 2022", person: "Yusuf", priority: "high" },
    { id: "d2", type: "debt_owed_to_me", description: "Ali schuldet mir 300 €", person: "Ali", priority: "low" },
    { id: "d3", type: "document", description: "Schuldschein im Tresor", person: "", priority: "medium" },
  ];
  d.janazahWishes = { ...d.janazahWishes, debtsAmanahNotes: "Zakat 2024 offen", obligationsNotes: "Versprechen an Mutter", donationWishes: "Brunnen spenden" };
  d.barzakhPlan = { ...d.barzakhPlan, importantDebtsAmanah: "Kredit bei Sparkasse", desiredSadaqaJariya: "Koranschule" };
  d.inheritanceProfile = { ...d.inheritanceProfile, debts: "Hypothek 80.000", desiredSadaqaJariya: "Drittel für Brunnen" };
  d.sadaqaJariya = { ...d.sadaqaJariya, preferredPot: "wasser", oneTimeAmount: "500 €" };
  return d;
}

describe("Separate sections: the free asset overview stays free, debts stay Plus", () => {
  it("plan matrix unchanged: assets free, debtsAmanah not", () => {
    expect(FREE_ACCOUNT_SECTIONS).toContain("assets");
    expect(FREE_ACCOUNT_SECTIONS).not.toContain("debtsAmanah");
  });

  it("free write path keeps the new asset fields and drops unknown ones; debts are not taken", () => {
    const asset = { id: "a9", type: "receivable", description: "Ali schuldet mir Geld", contactId: "p1", contactName: "Ali", documentType: "bank", amount: 300.555, currency: "EUR", evil: "x" };
    const free = freeSectionsOf({ assets: [asset, { id: "x", type: "cash", description: "Bargeld", currency: "XXX", amount: -5 }] as unknown as AssetEntry[], debtsAmanah: [] });
    expect(free.assets).toEqual([
      { id: "a9", type: "receivable", description: "Ali schuldet mir Geld", contactId: "p1", contactName: "Ali", documentType: "bank", amount: 300.56, currency: "EUR" },
      { id: "x", type: "cash", description: "Bargeld" },
    ]);
    expect("debtsAmanah" in free).toBe(false);
    expect(sanitizeAssets([{ id: "a", type: "spaceship", description: "x" }])).toEqual([]);
  });
});

describe("Migration without data loss", () => {
  it("old assets and debts keep every field; normalising is repeatable; wrong new values are dropped", () => {
    const before = folder();
    const once = migrateRawData(JSON.parse(JSON.stringify(before)));
    expect(normalizeData(JSON.parse(JSON.stringify(once)))).toEqual(once);
    expect(once.assets).toEqual(before.assets);
    expect(once.debtsAmanah).toEqual(before.debtsAmanah);
    for (const [s, k] of [["janazahWishes", "debtsAmanahNotes"], ["janazahWishes", "obligationsNotes"], ["janazahWishes", "donationWishes"], ["barzakhPlan", "importantDebtsAmanah"], ["inheritanceProfile", "debts"]] as const) {
      expect((once[s] as unknown as Record<string, string>)[k]).toBe((before[s] as unknown as Record<string, string>)[k]);
    }
    const n = normalizeDebts([{ id: "z", type: "loan", description: "Kredit", person: "", priority: "low", status: "weird", amount: "12", currency: "EUR", documentType: "nope", extra: "kept" }]);
    expect(n[0]).toEqual({ id: "z", type: "loan", description: "Kredit", person: "", priority: "low", currency: "EUR", extra: "kept" });
  });

  it("old free texts of other areas are listed once each, with the place they belong to now", () => {
    const d = folder();
    expect(legacyDebtTexts(d).map((e) => e.value)).toEqual(["Zakat 2024 offen", "Versprechen an Mutter", "Kredit bei Sparkasse", "Hypothek 80.000"]);
    expect(legacyDonationTexts(d).map((e) => e.value)).toEqual(["Brunnen spenden", "Koranschule", "Drittel für Brunnen"]);
    expect(legacyDebtTexts(d, ["barzakhPlan"]).map((e) => e.value)).toEqual(["Kredit bei Sparkasse"]);
  });
});

describe("Central reading (EA-15.2): no area asks again", () => {
  it("Janazah, Barzakh and Erbprofil no longer have own debt/donation fields", () => {
    const keys = getJanazahSections("de").flatMap((s) => s.fields.map((f) => f.key));
    for (const k of ["debtsAmanahNotes", "obligationsNotes", "donationWishes"]) expect(keys).not.toContain(k);
    expect(getJanazahSections("de").find((s) => s.id === "persoenlich")!.editor).toBe("personal");
    expect(barzakhFields.map((f) => f.key)).not.toContain("importantDebtsAmanah");
    expect(barzakhFields.map((f) => f.key)).not.toContain("desiredSadaqaJariya");
    expect(inheritanceFields.map((f) => f.key)).not.toContain("debts");
    expect(inheritanceFields.map((f) => f.key)).not.toContain("desiredSadaqaJariya");
  });

  it("open obligations exclude settled entries and old kinds; donations come from Sadaqa Jariya", () => {
    const d = folder();
    d.debtsAmanah.push({ id: "d4", type: "zakat", description: "Zakat 2025", person: "", priority: "high", status: "settled" });
    expect(openObligations(d).map((x) => x.id)).toEqual(["d1"]);
    expect(donationSummary(d)).toEqual(["Bevorzugter Zweck: Wasser & Infrastruktur", "Einmaliger Wunschbetrag: 500 €"]);
    const rows = centralObligationRows(d, ["janazahWishes"]);
    expect(rows[0][1]).toContain("Darlehen von Yusuf");
    expect(rows.map((r) => r[1])).toContain("Zakat 2024 offen");
    expect(rows.map((r) => r[1])).not.toContain("Kredit bei Sparkasse");
  });

  it("the filling assistant adds a debts entry to be sorted, never a Barzakh text; secrets refused", () => {
    expect(getQuestionById("gf-debts-hint")!.fieldPath).toBe("debtsAmanah");
    const d = fresh();
    const ok = applyConfirmedUpdates(d, [{ fieldPath: "debtsAmanah", label: "", value: "Kredit bei der Sparkasse", confidence: "high", moduleId: "schulden-amanah" }]);
    expect(ok.data.debtsAmanah).toHaveLength(1);
    expect(ok.data.debtsAmanah[0]).toMatchObject({ type: "hint", description: "Kredit bei der Sparkasse", status: "open" });
    expect(ok.data.barzakhPlan.importantDebtsAmanah).toBe("");
    const refused = applyConfirmedUpdates(d, [{ fieldPath: "debtsAmanah", label: "", value: "IBAN DE89 3704 0044 0532 0130 00", confidence: "high", moduleId: "schulden-amanah" }]);
    expect(refused.data.debtsAmanah).toHaveLength(0);
  });

  it("Erbprofil answers are never changed; differences to the asset overview are pointed out", () => {
    const d = folder();
    d.inheritanceProfile.realEstate = false;
    expect(profileAssetHints(d)).toHaveLength(1);
    d.inheritanceProfile.realEstate = true;
    expect(profileAssetHints(d)).toEqual([]);
  });
});

describe("Outputs", () => {
  it("documents, package and export read the central list and still show old texts; secrets withheld", () => {
    const d = folder();
    d.debtsAmanah.push({ id: "d5", type: "loan", description: "Autokredit", person: "Bank", counterpartyId: "p1", amount: 4500, currency: "EUR", status: "partial", documentType: "bank", locationHint: "PIN: 1234", priority: "medium" } as DebtAmanahItem);
    const schulden = JSON.stringify(buildSchulden(d));
    expect(schulden).toContain("Kredit oder Darlehen: Autokredit");
    expect(schulden).toContain("Gegenüber: Yusuf");
    expect(schulden).toContain("4.500 EUR");
    expect(schulden).toContain("Teilweise beglichen");
    expect(schulden).toContain("Bankunterlagen");
    expect(schulden).toContain(SECRET_WITHHELD);
    expect(schulden).not.toContain("1234");
    expect(schulden).toContain("Ali schuldet mir 300 €"); // old kind still printed
    // Fable M3: debts and donations of other areas only with the switch (the document goes to mosque and funeral director).
    expect(JSON.stringify(buildJanazah(d))).not.toContain("Darlehen von Yusuf");
    d.janazahWishes.wishes = { ...janazahStructured(d.janazahWishes), includeEstateInPrint: true };
    const janazah = JSON.stringify(buildJanazah(d));
    expect(janazah).toContain("Darlehen von Yusuf");
    expect(janazah).toContain("Zakat 2024 offen");
    expect(janazah).toContain("Brunnen spenden");
    const erb = JSON.stringify(buildErbprofil(d));
    expect(erb).toContain("Hypothek 80.000");
    expect(erb).toContain("Drittel für Brunnen");
    expect(erb).toContain("Autokredit");
    const pkg = JSON.stringify(buildPackage(d, new Set(["schulden", "vermoegen"]), new Set(["schulden", "vermoegen"])));
    expect(pkg).toContain("Autokredit");
    expect(pkg).toContain("Kredit bei Sparkasse");
    expect(pkg).not.toContain("1234");
    const exp = JSON.stringify(buildReadableEmergencySections(d));
    expect(exp).toContain("Autokredit");
    expect(exp).toContain("Hypothek 80.000");
    expect(debtDetail(d, d.debtsAmanah[0])).toContain("Gegenüber: Yusuf");
  });

  it("the asset printout shows contact and document, never amounts", () => {
    const d = folder();
    d.assets.push({ id: "a2", type: "cash", description: "Bargeld im Safe", amount: 2000, currency: "EUR", contactName: "Yusuf", documentType: "other" });
    const doc = JSON.stringify(buildVermoegen(d));
    expect(doc).toContain("Bargeld: Bargeld im Safe");
    expect(doc).toContain("Ansprechpartner: Yusuf");
    expect(doc).not.toContain("2.000");
    expect(doc).not.toContain("200.000");
  });

  it("amounts are parsed strictly", () => {
    expect(parseAmount("2.500")).toBe(2500);
    expect(parseAmount("2500,50")).toBe(2500.5);
    expect(parseAmount("1.250,5")).toBe(1250.5);
    expect(parseAmount("DE89")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });
});

describe("Pages", () => {
  it("debts: structured entry with contact and amount; a PIN blocks saving; entries can be edited", async () => {
    const d = folder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/schulden-amanah/page");
    render(<Page />);
    expect(screen.getByTestId("assets-reference").textContent).toContain("Immobilie: 1");
    fireEvent.change(screen.getByTestId("debt-type"), { target: { value: "loan" } });
    fireEvent.change(screen.getByTestId("debt-description"), { target: { value: "Autokredit" } });
    fireEvent.change(screen.getByTestId("debt-counterparty-select"), { target: { value: "p1" } });
    fireEvent.change(screen.getByTestId("debt-amount"), { target: { value: "4.500" } });
    fireEvent.change(screen.getByTestId("debt-location"), { target: { value: "PIN 123456" } });
    expect(screen.getByTestId("debt-error-locationHint")).toBeTruthy();
    expect((screen.getByTestId("debt-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("debt-location"), { target: { value: "Ordner Bank" } });
    act(() => {
      fireEvent.click(screen.getByTestId("debt-save"));
    });
    const saved = useAmanahStore.getState().debtsAmanah.at(-1)!;
    expect(saved).toMatchObject({ type: "loan", description: "Autokredit", counterpartyId: "p1", person: "Yusuf", amount: 4500, currency: "EUR", locationHint: "Ordner Bank", status: "open" });
    // Edit an old entry: its long text is not cut, its old kind stays.
    act(() => {
      fireEvent.click(screen.getAllByRole("button", { name: "Eintrag bearbeiten" })[0]);
    });
    fireEvent.change(screen.getByTestId("debt-status"), { target: { value: "partial" } });
    act(() => {
      fireEvent.click(screen.getByTestId("debt-save"));
    });
    expect(useAmanahStore.getState().debtsAmanah.find((x) => x.id === "d1")).toMatchObject({ description: "Darlehen von Yusuf, 2.000 €, seit 2022", type: "debt_owed", status: "partial", person: "Yusuf" });
  });

  it("assets: an IBAN blocks saving; a receivable with contact is stored in the free section", async () => {
    const d = folder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/vermoegen/page");
    render(<Page />);
    expect(screen.getByTestId("asset-page-obligations").textContent).toContain("Darlehen von Yusuf");
    fireEvent.change(screen.getByLabelText("Art"), { target: { value: "receivable" } });
    fireEvent.change(screen.getByLabelText("Wer schuldet dir was?"), { target: { value: "DE89 3704 0044 0532 0130 00" } });
    expect(screen.getByTestId("asset-error-description")).toBeTruthy();
    expect((screen.getByTestId("asset-add") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Wer schuldet dir was?"), { target: { value: "Ali, Privatdarlehen" } });
    fireEvent.change(screen.getByTestId("asset-contact-select"), { target: { value: "p1" } });
    act(() => {
      fireEvent.click(screen.getByTestId("asset-add"));
    });
    expect(useAmanahStore.getState().assets.at(-1)).toMatchObject({ type: "receivable", description: "Ali, Privatdarlehen", contactId: "p1", contactName: "Yusuf" });
    // The old entry keeps its hidden fields.
    expect(useAmanahStore.getState().assets[0]).toMatchObject({ approximateValue: "ca. 200.000", notes: "vermietet" });
  });

  it("Barzakh shows the central lists and the old texts instead of own fields", async () => {
    useAmanahStore.setState({ ...folder(), saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/barzakh/page");
    render(
      <I18nProvider>
        <Page />
      </I18nProvider>,
    );
    expect(screen.getByTestId("obligations-reference").textContent).toContain("Darlehen von Yusuf");
    expect(screen.getByTestId("donations-reference").textContent).toContain("Wasser");
    expect(screen.getByTestId("barzakh-central-legacy").textContent).toContain("Kredit bei Sparkasse");
    expect(screen.getByTestId("barzakh-central-legacy").textContent).toContain("Koranschule");
  });
});
