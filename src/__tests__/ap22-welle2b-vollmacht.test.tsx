/**
 * AP22 Welle 2 Teil B, Punkt 5: Vollmacht – „Online-Konten“ und „über den Tod hinaus“ getrennt,
 * Hinweis „rechtliche Prüfung ausstehend“, „Wer soll NICHT entscheiden“ als Auswahl aus Personen.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { normalizeData } from "@/lib/domain/migration";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { POA_LEGAL_REVIEW_NOTE, normalizePoaWishes, powerOfAttorneyRows } from "@/lib/vorsorge/power-of-attorney";

const fresh = () => structuredClone(defaultAmanahData);

describe("EA-07 Vollmacht, Owner-Entscheidung 01.12.2026", () => {
  it("both options stay separate; the legal-review note and excluded people appear in outputs; old text kept", () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester" }];
    d.powerOfAttorney = { ...d.powerOfAttorney, excludedPersons: "Onkel Ali", wishes: { ...normalizePoaWishes({})!, onlineAccounts: "ja", beyondDeath: "offen", excludedPeople: [{ id: "p1", name: "Amina" }, { name: "Onkel Ali" }] } };
    const n = normalizeData(JSON.parse(JSON.stringify(d)));
    expect(n.powerOfAttorney.excludedPersons).toBe("Onkel Ali");
    const rows = powerOfAttorneyRows(n);
    expect(rows).toContainEqual(["Auch für Online-Konten", "Ja"]);
    expect(rows).toContainEqual(["Auch über den Tod hinaus", "Noch offen"]);
    expect(rows).toContainEqual(["Hinweis", POA_LEGAL_REVIEW_NOTE]);
    expect(rows).toContainEqual(["Soll nicht entscheiden", "Amina, Onkel Ali"]);
    expect(rows).toContainEqual(["Wer soll NICHT entscheiden? (früher eingetragen)", "Onkel Ali"]);
    expect(normalizePoaWishes({ excludedPeople: "x" })!.excludedPeople).toEqual([]);
  });

  it("page: separate selects, note visible, excluded people chosen from contacts", async () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester" }];
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/vollmacht/page");
    render(<Page />);
    expect(screen.getByTestId("poa-online")).toBeTruthy();
    expect(screen.getByTestId("poa-beyond-death")).toBeTruthy();
    expect(screen.getByTestId("poa-legal-review").textContent).toContain("Rechtliche Prüfung ausstehend");
    act(() => {
      fireEvent.click(screen.getByTestId("poa-excluded-member-p1"));
    });
    expect(useAmanahStore.getState().powerOfAttorney.wishes!.excludedPeople).toEqual([{ id: "p1", name: "Amina" }]);
  });
});
