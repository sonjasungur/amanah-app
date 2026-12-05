/**
 * Fable review of Strang B, remaining findings: N2, N9, N10, N11 and the follow-up R1, N4, N8, M5d.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { serveUnreviewed } from "./unreviewed-fetch";
import { I18nProvider } from "@/lib/i18n/context";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { burialRows, deriveBurialDecision } from "@/lib/vorsorge/burial-decision";
import { buildJanazah } from "@/lib/documents/model";
import { buildFamilyLetterTemplate } from "@/lib/export/family-letter-template";
import { clearLegacyGhuslText, legacyGhuslKafanEntries } from "@/lib/vorsorge/ghusl-kafan-wishes";
import { parseGuidedAnswer } from "@/lib/guided-flow/answer-parser";
import { getQuestionById } from "@/lib/guided-flow/question-plan";
import { isAllowedFieldPath } from "@/lib/guided-flow/config";
import { inheritanceConversationPoints } from "@/lib/domain/validation";
import { barzakhFields, sadaqaFields } from "@/lib/modules/fields";
import { schoolState } from "@/lib/testament/steps";
import { childCounts } from "@/lib/testament/children";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/ghusl-kafan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("N2 free texts in Janazah, Ghusl and burial", () => {
  it("a new secret-like entry is not saved; an old stored value is kept and shown with a message", async () => {
    const d = fresh();
    d.ghuslKafan = { ...d.ghuslKafan, notes: "Kennwort: alt123" };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const { GhuslKafanEditor } = await import("@/components/vorsorge/ghusl-kafan-editor");
    render(<GhuslKafanEditor />);
    expect((screen.getByTestId("ghusl-kafan-notes") as HTMLTextAreaElement).value).toBe("Kennwort: alt123");
    expect(screen.getAllByTestId("guarded-text-error").length).toBeGreaterThan(0);
    act(() => {
      fireEvent.change(screen.getByTestId("ghusl-notes"), { target: { value: "PIN 123456" } });
      fireEvent.blur(screen.getByTestId("ghusl-notes"));
    });
    expect((screen.getByTestId("ghusl-notes") as HTMLTextAreaElement).value).toBe("PIN 123456");
    expect(useAmanahStore.getState().ghuslKafan.wishes?.ghuslNotes ?? "").toBe("");
    act(() => {
      fireEvent.change(screen.getByTestId("ghusl-notes"), { target: { value: "Narbe am Arm" } });
      fireEvent.blur(screen.getByTestId("ghusl-notes"));
    });
    expect(useAmanahStore.getState().ghuslKafan.wishes!.ghuslNotes).toBe("Narbe am Arm");
    act(() => {
      fireEvent.change(screen.getByTestId("ghusl-kafan-notes"), { target: { value: "Bitte ruhig" } });
      fireEvent.blur(screen.getByTestId("ghusl-kafan-notes"));
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Bitte ruhig");
  });
});

describe("N11 duplicate old text", () => {
  it("deleting it clears both former places", () => {
    const d = fresh();
    d.janazahWishes = { ...d.janazahWishes, preferredGhuslPersons: "Team Moschee" };
    d.ghuslKafan = { ...d.ghuslKafan, preferredGhuslTeam: "team moschee " };
    expect(legacyGhuslKafanEntries(d)).toHaveLength(1);
    const next = clearLegacyGhuslText(d, "Team Moschee");
    expect(legacyGhuslKafanEntries({ ...d, ...next })).toHaveLength(0);
  });
});

describe("N9 remaining duplicates", () => {
  it("Barzakh and Sadaqa no longer ask for people as free text; Janazah prints the old burial contact once", () => {
    expect(barzakhFields.map((f) => f.key)).not.toContain("peopleToContact");
    expect(sadaqaFields.map((f) => f.key)).not.toContain("personToVerify");
    const d = fresh();
    d.burialPreference = { ...d.burialPreference, contactPerson: "Onkel Ali" };
    expect(JSON.stringify(buildJanazah(d)).match(/Onkel Ali/g)).toHaveLength(1);
  });

  it("Barzakh shows who should be informed from the Janazah wishes and keeps the old text", async () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester" }];
    d.janazahWishes.wishes = { version: 1, delayPriority: "", school: "", prayerWishes: [], prayerLeader: "", notifyPeople: [{ id: "p1", name: "Amina" }], notifyGroups: [], notifyWays: [], includePeople: [], womenParticipation: "" };
    d.barzakhPlan = { ...d.barzakhPlan, peopleToContact: "Nachbar Ali" };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/barzakh/page");
    render(
      <I18nProvider>
        <Page />
      </I18nProvider>,
    );
    expect(screen.getByTestId("notify-reference").textContent).toContain("Amina");
    expect(screen.getByTestId("barzakh-contacts-legacy").textContent).toContain("Nachbar Ali");
  });

  it("Sadaqa: the verifier is chosen from contacts, the name kept as text", async () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester" }];
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { default: Page } = await import("@/app/dashboard/sadaqa-jariya/page");
    render(
      <I18nProvider>
        <Page />
      </I18nProvider>,
    );
    act(() => {
      fireEvent.change(screen.getByTestId("sadaqa-verifier-choice-select"), { target: { value: "p1" } });
    });
    expect(useAmanahStore.getState().sadaqaJariya).toMatchObject({ personToVerify: "Amina", personToVerifyId: "p1" });
  });
});

describe("N10 filling assistant", () => {
  it("Islamic burial is a confirmation; 'nein' writes nothing; the old burial note is no target", async () => {
    const q = getQuestionById("gf-janazah-burial")!;
    expect(q.confirmationOnly).toBe(true);
    expect((await parseGuidedAnswer(fresh(), q.id, "ja")).suggestedUpdates[0]?.value).toBe(true);
    expect((await parseGuidedAnswer(fresh(), q.id, "nein")).suggestedUpdates).toEqual([]);
    expect(isAllowedFieldPath("burialPreference.familyNote")).toBe(false);
  });
  it("conversation points read the central Sadaqa Jariya wishes", () => {
    expect(inheritanceConversationPoints(fresh().inheritanceProfile, { hasSadaqaWishes: true }).join(" ")).toContain("Sadaqa Jariya");
  });
});

describe("Follow-up: R1, N4, N8, M5d", () => {
  it("R1: the old family-grave text is always printed", () => {
    const d = fresh();
    d.janazahWishes = { ...d.janazahWishes, familyGrave: "Nein, keins" };
    expect(burialRows(d)).toContainEqual(["Familiengrab (eigene Angabe)", "Nein, keins"]);
    d.janazahWishes.burial = { ...deriveBurialDecision(d), familyGraveStatus: "exists", firstConfirmed: true };
    expect(burialRows(d).find(([l]) => l === "Familiengrab")![1]).toContain("Nein, keins");
    expect(JSON.stringify(buildJanazah(d))).toContain("Nein, keins");
  });
  it("N4: the family letter ignores a hidden alternative", () => {
    const d = fresh();
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "open" }, alternative: { kind: "germany" }, firstConfirmed: true };
    expect(buildFamilyLetterTemplate(d)).not.toContain("Alternative");
  });
  it("N8: different schools are a contradiction, never chosen silently", () => {
    const prep = fresh().testamentPreparation;
    expect(schoolState(prep, "hanafi")).toEqual({ known: "hanafi" });
    const other = { ...prep, islamicModel: { ...prep.islamicModel, preferredSchool: "maliki" as const } };
    expect(schoolState(other, "hanafi").conflict).toContain("Widerspruch");
    expect(schoolState(other, "hanafi").known).toBeUndefined();
  });
  it("M5d: 'minderjährige Kinder: ja' with 'keine Kinder' is reported", () => {
    const d = fresh();
    d.testamentPreparation.islamicModel.hasChildren = "nein";
    d.testamentPreparation.legalFacts.minorChildren = "ja";
    expect(childCounts(d).contradictions.join(" ")).toContain("minderjährige Kinder: ja");
  });
});
