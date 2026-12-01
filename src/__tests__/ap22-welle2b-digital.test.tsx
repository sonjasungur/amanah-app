/**
 * AP22 Welle 2 Teil B, Punkt 6: Schreibvorlagen für den digitalen Nachlass (EA-18.3).
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData, DigitalLegacyItem } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { LETTER_RULE, LETTER_STATUS, LETTER_TEMPLATES, MAILTO_MAX, fillLetter, mailtoHref, prefillValues, providerLink, templatesFor } from "@/lib/vorsorge/digital-letters";

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
const netflix: DigitalLegacyItem = { id: "n1", description: "", locationHint: "", category: "subscription", provider: { knownId: "netflix", name: "Netflix" }, reference: "Familienabo", treatments: ["cancel"], trustedPersonId: "p1" };

function folder(): AmanahOrdnerData {
  const d = fresh();
  d.emergencyCard = { ...d.emergencyCard, name: "Fatima Test", birthDate: "1978-03-15" };
  d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester", phone: "0170 1111" }];
  d.digitalLegacy = [netflix, { id: "f1", description: "", locationHint: "", category: "social", provider: { knownId: "facebook", name: "Facebook" }, treatments: ["memorialize"] }];
  return d;
}

describe("Templates", () => {
  it("the 8 unreviewed templates are used unchanged; the rule says nothing is sent", () => {
    expect(LETTER_TEMPLATES).toHaveLength(8);
    expect(LETTER_STATUS).toContain("UNGEPRÜFT");
    expect(LETTER_RULE).toContain("versendet nichts und kündigt nichts automatisch");
    expect(templatesFor("subscription").map((t) => t.id)).toEqual(["kuendigung-todesfall-allgemein", "kuendigung-streaming-abo"]);
    expect(templatesFor("telecom").map((t) => t.id)).toEqual(["kuendigung-telekommunikation", "kuendigung-todesfall-allgemein"]);
  });

  it("prefills name, birth date, provider, account name and sender; numbers stay open placeholders", () => {
    const d = folder();
    const values = prefillValues(d, netflix, new Date("2026-12-01T10:00:00Z"));
    expect(values).toMatchObject({ "verstorbene_person.name": "Fatima Test", "verstorbene_person.geburtsdatum": "15.03.1978", "anbieter.name": "Netflix", konto_bezeichnung: "Familienabo", "absender.name": "Amina", "absender.telefon": "0170 1111" });
    const letter = fillLetter(templatesFor("subscription")[0], values);
    expect(letter.full).toContain("Fatima Test");
    expect(letter.full).toContain("[Vertrags- oder Kundennummer]");
    expect(letter.full).toContain("[Todestag]");
    expect(letter.head).toContain("Netflix");
  });

  it("e-mail draft without recipient; too long texts are copied instead; provider form link for social networks", () => {
    const t = templatesFor("social")[0];
    const social = folder().digitalLegacy[1];
    expect(providerLink(t, social)).toMatch(/^https:\/\/www\.facebook\.com\//);
    const short = fillLetter(t, {});
    expect(mailtoHref(short)).toMatch(/^mailto:\?subject=/);
    expect(mailtoHref({ ...short, body: "x".repeat(MAILTO_MAX) })).toBeNull();
  });
});

describe("Page", () => {
  it("contract number goes into the letter only and is never stored; the notice is visible", async () => {
    const d = folder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const before = JSON.stringify(useAmanahStore.getState().digitalLegacy);
    const { default: Page } = await import("@/app/dashboard/digitaler-nachlass/page");
    render(<Page />);
    act(() => {
      fireEvent.click(screen.getAllByTestId("digital-letter-open")[0]);
    });
    expect(screen.getByTestId("digital-letter-rule").textContent).toContain("Keine automatische Kündigung");
    expect(screen.getByTestId("digital-letter-status").textContent).toContain("UNGEPRÜFT");
    fireEvent.change(screen.getByTestId("digital-letter-field-vertragsnummer"), { target: { value: "K-99887766" } });
    fireEvent.change(screen.getByTestId("digital-letter-field-todestag"), { target: { value: "01.12.2026" } });
    const preview = (screen.getByTestId("digital-letter-preview") as HTMLTextAreaElement).value;
    expect(preview).toContain("K-99887766");
    expect(preview).toContain("Familienabo");
    expect(JSON.stringify(useAmanahStore.getState())).not.toContain("K-99887766");
    expect(JSON.stringify(useAmanahStore.getState().digitalLegacy)).toBe(before);
    expect(screen.getByTestId("digital-letter-mailto").getAttribute("href")).toMatch(/^mailto:\?subject=/);
  });
});
