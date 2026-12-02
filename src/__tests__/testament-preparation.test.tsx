import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { PREPARATION_STEPS, isStepRelevant, writeStepValue } from "@/lib/testament/steps";
import { buildLawyerQuestions } from "@/lib/testament/lawyer-questions";
import { toFaraidInput } from "@/lib/testament/faraid-mapping";
import { calculateFaraid, isRuleSetDisplayable } from "@/lib/inheritance";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import TestamentVorbereitungPage from "@/app/dashboard/testament/vorbereitung/page";
import { I18nProvider } from "@/lib/i18n/context";

const renderPage = () => render(<I18nProvider><TestamentVorbereitungPage /></I18nProvider>);

function data(overrides: Partial<AmanahOrdnerData["testamentPreparation"]["legalFacts"]> = {}, islamic = {}, profile = {}): AmanahOrdnerData {
  const base = structuredClone(defaultAmanahData);
  base.testamentPreparation.legalFacts = { ...base.testamentPreparation.legalFacts, ...overrides };
  base.testamentPreparation.islamicModel = { ...base.testamentPreparation.islamicModel, ...islamic };
  base.inheritanceProfile = { ...base.inheritanceProfile, ...profile };
  return base;
}

describe("questionnaire logic", () => {
  it("skips steps that do not apply", () => {
    const single = data({ maritalStatus: "ledig" }).testamentPreparation;
    const ids = PREPARATION_STEPS.filter((s) => isStepRelevant(single, s)).map((s) => s.id);
    expect(ids).not.toContain("regime");
    expect(ids).not.toContain("abroadCountries");
    const married = writeStepValue(single, PREPARATION_STEPS.find((s) => s.id === "marital")!, "verheiratet");
    expect(PREPARATION_STEPS.filter((s) => isStepRelevant(married, s)).map((s) => s.id)).toContain("regime");
  });

  it("derives lawyer questions from the answers — questions, not answers", () => {
    const q = buildLawyerQuestions(
      data({ maritalStatus: "verheiratet", assetsAbroad: "ja", assetsAbroadCountries: "Türkei", citizenships: "deutsch, türkisch" }, { wantsIslamicDistribution: "ja" })
    ).map((x) => x.id);
    expect(q).toEqual(expect.arrayContaining(["form", "islamic", "pflichtteil", "regime", "joint", "international", "abroad", "storage"]));
    expect(buildLawyerQuestions(data({ maritalStatus: "ledig", existingWill: "nein", citizenships: "deutsch" })).map((x) => x.id)).toEqual(["form", "storage"]);
  });

  it("reports missing answers instead of guessing", () => {
    const res = toFaraidInput(data());
    expect("missing" in res && res.missing).toEqual(expect.arrayContaining(["Eigenes Geschlecht", "Lebt der Vater?", "Leben Großeltern?"]));
  });

  it("maps complete answers; the result is never displayable while the rule set is unreviewed", () => {
    const res = toFaraidInput(
      data(
        { maritalStatus: "verheiratet", differentReligionRelatives: "nein" },
        { ownGender: "male", fatherAlive: "nein", motherAlive: "nein", grandparentsAlive: "nein", grandchildrenViaDeceasedSon: "nein", halfSiblings: "nein", adoptedChildren: "nein", moreThanOneSpouse: "nein", hasChildren: "ja", expectedChild: "nein", unclearParentage: "nein", missingRelative: "nein", otherSpecialCircumstances: "nein" },
        { sons: 1, daughters: 1, siblings: false, spouseAlive: true, stepchildren: false, fosterChildren: false }
      )
    );
    if (!("input" in res)) throw new Error("expected input");
    const result = calculateFaraid(res.input);
    expect(result.status).toBe("calculated");
    expect(isRuleSetDisplayable(result.ruleSet, true)).toBe(false);
  });
});

describe("preparation page", () => {
  beforeEach(() => useAmanahStore.setState({ ...structuredClone(defaultAmanahData) }));
  afterEach(() => vi.unstubAllEnvs());

  it("is locked without the feature flag", () => {
    renderPage();
    expect(screen.getByTestId("testament-preparation-locked")).toBeTruthy();
  });

  it("walks one question per step to a separated summary with a locked model", () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    useAmanahStore.setState({ inheritanceProfile: { ...defaultAmanahData.inheritanceProfile, sons: 1, daughters: 1, siblings: false, spouseAlive: true, stepchildren: false, fosterChildren: false } });
    renderPage();
    const answer = (label: string) => fireEvent.click(screen.getAllByRole("button", { name: label })[0]);
    answer("Verheiratet");
    answer("Zugewinngemeinschaft");
    fireEvent.click(screen.getByTestId("preparation-next")); // citizenship (text)
    answer("In Deutschland");
    answer("Nein"); // existing will
    answer("Nein"); // joint will
    answer("Ja"); // real estate
    answer("Nein"); // abroad
    answer("Nein"); // business
    answer("Nein"); // other religion
    answer("Nein"); // minor children
    answer("Ja"); // islamic wish
    answer("Hanafitisch");
    answer("ein Mann");
    answer("Ja"); // living children
    // Owner decision 01.12.2026: counts asked directly; the profile values are offered, not copied silently.
    expect(screen.getByTestId("count-suggestion").textContent).toContain("1");
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    fireEvent.click(screen.getByTestId("preparation-next"));
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    fireEvent.click(screen.getByTestId("preparation-next"));
    answer("Nein"); // father
    answer("Nein"); // mother
    answer("Nein"); // grandparents
    answer("Nein"); // grandchildren
    answer("Nein"); // half siblings
    answer("Nein"); // adopted children
    answer("Nein"); // more than one marriage
    // "other relatives" is not asked when there is a son.
    answer("Nein"); // expected child
    answer("Nein"); // child outside marriage / unclear parentage
    answer("Nein"); // missing relative
    answer("Nein"); // other special circumstances
    fireEvent.click(screen.getByTestId("preparation-next"));
    fireEvent.click(screen.getByTestId("preparation-next"));
    expect(screen.getByTestId("bequest-editor")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Für wen?"), { target: { value: "Aisha" } });
    fireEvent.change(screen.getByLabelText("Betrag in Euro"), { target: { value: "1.000" } });
    fireEvent.click(screen.getByTestId("bequest-add"));
    fireEvent.click(screen.getByTestId("preparation-next"));
    answer("Nein"); // executor wish
    expect(screen.getByTestId("preparation-summary")).toBeTruthy();
    expect(screen.getByTestId("bequest-summary").textContent).toContain("1.000 € für Aisha");
    expect(screen.getByTestId("bequest-summary").textContent).toContain("Unverbindliche Wünsche zur fachlichen Prüfung");
    // Owner 02.12.2026: the norm references need the release of the subject area recht; until then one neutral line.
    expect(screen.getByTestId("preparation-lawyer-questions").textContent).not.toMatch(/§|BGB/);
    expect(screen.getByTestId("lawyer-norms-locked").textContent).toContain("Hinweis zur rechtlichen Einordnung folgt nach Prüfung");
    expect(screen.getByTestId("faraid-locked").textContent).toContain("gesperrt");
    expect(screen.getByText(/Gesprächsunterlage – kein Testament/)).toBeTruthy();
  });

  it("shows no model at all when no Islamic distribution is wanted", () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    const prep = structuredClone(defaultAmanahData.testamentPreparation);
    prep.islamicModel.wantsIslamicDistribution = "nein";
    prep.currentStep = PREPARATION_STEPS.length;
    useAmanahStore.setState({ testamentPreparation: prep });
    renderPage();
    expect(screen.getByTestId("faraid-not-wanted")).toBeTruthy();
    expect(screen.queryByTestId("faraid-locked")).toBeNull();
    expect(screen.getByTestId("preparation-islamic-model").textContent).not.toContain("fehlen");
  });
});

describe("Fable RC-L6: the conversation paper checks every free text before output", () => {
  beforeEach(() => useAmanahStore.setState({ ...structuredClone(defaultAmanahData) }));
  afterEach(() => vi.unstubAllEnvs());

  it("withholds a secret-like text in wishes, charitable wishes and persons; ordinary text stays", () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "true");
    const prep = structuredClone(defaultAmanahData.testamentPreparation);
    prep.personalWishes.wishes = "Die Uhr für Yusuf. Tresor-PIN 4711";
    prep.personalWishes.charitableWishes = "Tresor-PIN 4711";
    prep.personalWishes.executorPerson = "Tresor-PIN 4711";
    prep.personalWishes.guardianPerson = "Aisha Beispiel";
    prep.currentStep = PREPARATION_STEPS.length;
    useAmanahStore.setState({ testamentPreparation: prep });
    renderPage();
    const text = screen.getByTestId("preparation-summary").textContent!;
    expect(text).not.toContain("4711");
    expect(text).toContain("Nicht ausgegeben");
    expect(text).toContain("Aisha Beispiel");
    // stored data unchanged
    expect(useAmanahStore.getState().testamentPreparation.personalWishes.wishes).toContain("4711");
  });
});
