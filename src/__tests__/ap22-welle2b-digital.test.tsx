/**
 * AP22 Welle 2 Teil B, Punkt 6: Schreibvorlagen für den digitalen Nachlass (EA-18.3).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveUnreviewed } from "./unreviewed-fetch";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData, DigitalLegacyItem } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { MAILTO_MAX, fillLetter, mailtoHref, prefillValues, providerLink, templatesFor as templatesForAll } from "@/lib/vorsorge/digital-letters";
import { LETTER_TEMPLATE_SET } from "@/lib/vorsorge/digital-letter-templates";
import type { DigitalCategory } from "@/lib/domain/types";

const LETTER_TEMPLATES = LETTER_TEMPLATE_SET.vorlagen;
const LETTER_STATUS = LETTER_TEMPLATE_SET.status;
const LETTER_RULE = LETTER_TEMPLATE_SET.rule;
const HEAD = LETTER_TEMPLATE_SET.briefkopf;
const templatesFor = (c: DigitalCategory) => templatesForAll(LETTER_TEMPLATES, c);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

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
    const letter = fillLetter(templatesFor("subscription")[0], HEAD, values);
    expect(letter.full).toContain("Fatima Test");
    expect(letter.full).toContain("[Vertrags- oder Kundennummer]");
    expect(letter.full).toContain("[Todestag]");
    expect(letter.head).toContain("Netflix");
  });

  it("e-mail draft without recipient; too long texts are copied instead; provider form link for social networks", () => {
    const t = templatesFor("social")[0];
    const social = folder().digitalLegacy[1];
    expect(providerLink(t, social)).toMatch(/^https:\/\/www\.facebook\.com\//);
    const short = fillLetter(t, HEAD, {});
    expect(mailtoHref(short)).toMatch(/^mailto:\?subject=/);
    expect(mailtoHref({ ...short, body: "x".repeat(MAILTO_MAX) })).toBeNull();
  });
});

describe("Page", () => {
  it("contract number goes into the letter only and is never stored; the notice is visible", async () => {
    const d = folder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const before = JSON.stringify(useAmanahStore.getState().digitalLegacy);
    await serveUnreviewed(true);
    const { default: Page } = await import("@/app/dashboard/digitaler-nachlass/page");
    render(<Page />);
    const open = await screen.findAllByTestId("digital-letter-open");
    act(() => {
      fireEvent.click(open[0]);
    });
    expect(screen.getByTestId("digital-letter-rule").textContent).toContain("Keine automatische Kündigung");
    expect(screen.getByTestId("digital-letter-status").textContent).toContain("Freigegeben nach fachlicher Prüfung"); // RC-N6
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

describe("Owner rule: no unreviewed legal templates in production", () => {
  it("without the preview switch the route sends nothing and no letter is offered", async () => {
    useAmanahStore.setState({ ...folder(), saveStatus: "idle" });
    await serveUnreviewed(false);
    const { GET } = await import("@/app/api/digitaler-nachlass/vorlagen/route");
    expect(await (await GET()).json()).toEqual({ preview: false });
    const { default: Page } = await import("@/app/dashboard/digitaler-nachlass/page");
    render(<Page />);
    await screen.findAllByTestId("digital-entry");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("digital-letter-open")).toBeNull();
  });

  it("with the preview switch and the release (RC-M3) the 8 templates go out with status and rule", async () => {
    await serveUnreviewed(true);
    const { GET } = await import("@/app/api/digitaler-nachlass/vorlagen/route");
    // RC-M3 (Owner 02.12.2026): the preview switch alone sends nothing; every template needs its release.
    expect(await (await GET()).json()).toEqual({ preview: false });
    const { vorlagenAntwort } = await import("@/lib/release/b-inhalte");
    const { bFreigabe } = await import("./helpers/b-freigabe");
    const body = vorlagenAntwort(bFreigabe(true)) as { preview: true; vorlagen: unknown[]; status: string };
    expect(body.preview).toBe(true);
    expect(body.vorlagen).toHaveLength(8);
    expect(body.status).not.toContain("UNGEPRÜFT"); // RC-N6: released templates carry no draft mark
  });
});
