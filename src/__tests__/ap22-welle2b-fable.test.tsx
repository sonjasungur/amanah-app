/**
 * Fable review of Strang B (PRUEFUNG-FABLE-STRANG-B.md): M1, M3, M4, M5, M6 and low findings.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { serveUnreviewed } from "./unreviewed-fetch";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import { burialChecklistTargets, burialConflicts, burialDecision, burialRows, deriveBurialDecision } from "@/lib/vorsorge/burial-decision";
import { buildJanazah, buildSchulden } from "@/lib/documents/model";
import { getModuleProgress } from "@/lib/domain/validation";
import { getArea, getAreaState } from "@/lib/vorsorge/areas";
import { childCounts } from "@/lib/testament/children";
import { toFaraidInput } from "@/lib/testament/faraid-mapping";
import { PREPARATION_STEPS, isStepRelevant, stepIndexAfter, writeStepValue } from "@/lib/testament/steps";
import { GHUSL_WASHER_LABELS, KAFAN_SCENT_LABELS, normalizeGhuslKafanStructured } from "@/lib/vorsorge/ghusl-kafan-wishes";
import { janazahStructured, normalizeJanazahStructured } from "@/lib/vorsorge/janazah-wishes";
import { parseChecklistTarget } from "@/lib/burial/checklists";
import { normalizeDebts } from "@/lib/vorsorge/estate";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/ghusl-kafan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("M1 burial print", () => {
  it("after the person chose the first wish, contradicting old yes/no answers are not printed; free texts are", () => {
    const d = fresh();
    d.janazahWishes = { ...d.janazahWishes, repatriation: "yes", repatriationNotes: "Zur Not Bosnien" };
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "germany" }, alternative: { kind: "none" }, firstConfirmed: true };
    const rows = burialRows(d);
    expect(rows.find(([l]) => l.startsWith("Überführung ins Ausland"))).toBeUndefined();
    expect(rows.some(([, v]) => v === "Zur Not Bosnien")).toBe(true);
    expect(JSON.stringify(buildJanazah(d))).not.toContain('"label":"Überführung ins Ausland (früher eingetragen)"');
  });

  it("'bitte prüfen' stays until the first wish itself is chosen (not on other changes)", () => {
    const d = fresh();
    d.janazahWishes = { ...d.janazahWishes, burialGermany: true };
    d.burialPreference = { ...d.burialPreference, repatriationPreferred: true };
    d.janazahWishes.burial = { ...deriveBurialDecision(d), criteria: ["costs"] };
    expect(burialConflicts(d)).toHaveLength(1);
    expect(burialRows(d).find(([l]) => l === "Erster Wunsch")![1]).toContain("abgeleitet");
    d.janazahWishes.burial = { ...burialDecision(d), first: { kind: "germany" }, firstConfirmed: true };
    expect(burialConflicts(d)).toEqual([]);
    expect(normalizeData(JSON.parse(JSON.stringify(d))).janazahWishes.burial!.firstConfirmed).toBe(true);
  });

  it("a hidden alternative (first wish 'open') is neither printed nor gets a checklist", () => {
    const d = fresh();
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "open" }, alternative: { kind: "germany" }, bundesland: "BW", firstConfirmed: true };
    expect(burialRows(d).find(([l]) => l === "Alternative")![1]).toBeNull();
    expect(burialChecklistTargets(burialDecision(d))).toEqual([]);
  });
});

describe("M3 privacy default of the Janazah document", () => {
  it("no debt titles or donation amounts unless switched on; own Janazah texts stay; no checklist sentence without list", () => {
    const d = fresh();
    d.debtsAmanah = [{ id: "d1", type: "debt_owed", description: "Privatdarlehen von Onkel Yusuf", person: "", priority: "high" }];
    d.sadaqaJariya = { ...d.sadaqaJariya, monthlyAmount: "50 €" };
    d.janazahWishes = { ...d.janazahWishes, debtsAmanahNotes: "Zakat 2024 offen" };
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "repatriation", country: "TR" }, firstConfirmed: true };
    const off = JSON.stringify(buildJanazah(d));
    expect(off).not.toContain("Onkel Yusuf");
    expect(off).not.toContain("50 €");
    expect(off).toContain("Zakat 2024 offen");
    expect(off).toContain("Stehen in den eigenen Dokumenten");
    expect(off).not.toContain("Die Liste der Unterlagen steht in diesem Dokument");
    d.janazahWishes.wishes = { ...janazahStructured(d.janazahWishes), includeEstateInPrint: true };
    const on = JSON.stringify(buildJanazah(d));
    expect(on).toContain("Onkel Yusuf");
    expect(on).toContain("50 €");
  });
});

describe("M4 module progress from new and old structure", () => {
  it("old Ghusl text and old city count as before; new structure counts too; consistent with the area status", () => {
    const d = fresh();
    expect(getModuleProgress(d, "ghusl-kafan").percent).toBe(0);
    d.ghuslKafan = { ...d.ghuslKafan, whoMayBePresent: "Meine Schwester" };
    d.burialPreference = { ...d.burialPreference, cityPlz: "70173 Stuttgart" };
    expect(getModuleProgress(d, "ghusl-kafan").percent).toBe(100);
    expect(getModuleProgress(d, "bestattung").percent).toBe(100);
    const e = fresh();
    e.ghuslKafan.wishes = { ...normalizeGhuslKafanStructured({})!, washer: "team" };
    e.janazahWishes = { ...e.janazahWishes, burialGermany: true };
    expect(getModuleProgress(e, "ghusl-kafan").percent).toBe(100);
    expect(getModuleProgress(e, "bestattung").percent).toBe(100);
    expect(getAreaState(e, getArea("janazah")).missing).not.toContain("Ort der Beisetzung");
  });
});

describe("M5 child counts", () => {
  const withModel = (m: Partial<AmanahOrdnerData["testamentPreparation"]["islamicModel"]>, profile: Partial<AmanahOrdnerData["inheritanceProfile"]> = {}) => {
    const d = fresh();
    d.inheritanceProfile = { ...d.inheritanceProfile, ...profile };
    d.testamentPreparation = { ...d.testamentPreparation, islamicModel: { ...d.testamentPreparation.islamicModel, ...m } };
    return d;
  };
  it("a) only one number given → missing, no fallback to the profile", () => {
    const d = withModel({ hasChildren: "ja", sonsCount: 2 }, { sons: 1, daughters: 1 });
    expect(childCounts(d)).toMatchObject({ incomplete: true, sons: 2, daughters: null, source: "preparation" });
    const r = toFaraidInput(d);
    expect("missing" in r && r.missing).toContain("Anzahl der Töchter (in der Vorbereitung)");
  });
  it("b) after 'nein' the hidden numbers are cleared and not read", () => {
    const step = PREPARATION_STEPS.find((s) => s.id === "hasChildren")!;
    const d = withModel({ hasChildren: "ja", sonsCount: 2, daughtersCount: 1 });
    const next = writeStepValue(d.testamentPreparation, step, "nein");
    expect(next.islamicModel).toMatchObject({ sonsCount: null, daughtersCount: null });
    const stale = withModel({ hasChildren: "nein", sonsCount: 2, daughtersCount: 1 });
    expect(childCounts(stale).sons).toBeNull();
    const r = toFaraidInput(stale);
    expect("missing" in r ? r.missing.join(" ") : "").not.toContain("im Erbprofil sind Kinder eingetragen");
  });
  it("c) the step position follows the step id when earlier steps appear or disappear", () => {
    const prep = withModel({}).testamentPreparation;
    const relevant = (p: typeof prep) => PREPARATION_STEPS.filter((s) => isStepRelevant(p, s)).map((s) => s.id);
    const step = PREPARATION_STEPS.find((s) => s.id === "hasChildren")!;
    const next = writeStepValue(prep, step, "ja");
    const at = stepIndexAfter(next, "hasChildren", 1);
    expect(relevant(next)[at]).toBe("sonsCount");
    const no = writeStepValue(prep, step, "nein");
    expect(relevant(no)[stepIndexAfter(no, "hasChildren", 1)]).toBe("father");
  });
  it("d) 'minderjährige Kinder: ja' stays visible after 'keine Kinder'", () => {
    const d = withModel({ hasChildren: "nein" });
    const minor = PREPARATION_STEPS.find((s) => s.id === "minorChildren")!;
    expect(isStepRelevant(d.testamentPreparation, minor)).toBe(false);
    d.testamentPreparation.legalFacts = { ...d.testamentPreparation.legalFacts, minorChildren: "ja" };
    expect(isStepRelevant(d.testamentPreparation, minor)).toBe(true);
  });
  it("N8: the legal school is asked once; a school from the Janazah wishes skips the question", () => {
    const school = PREPARATION_STEPS.find((s) => s.id === "school")!;
    const prep = fresh().testamentPreparation;
    expect(isStepRelevant(prep, school)).toBe(true);
    expect(isStepRelevant(prep, school, { knownSchool: "hanafi" })).toBe(false);
  });
});

describe("M6 neutral labels; remarks only with preview", () => {
  it("client labels carry no religious remarks", () => {
    const text = [...Object.values(GHUSL_WASHER_LABELS), ...Object.values(KAFAN_SCENT_LABELS)].join(" ");
    expect(text).not.toMatch(/Schulen|zulässig|überliefert/);
  });
  it("without preview the page shows neutral labels; with preview the remarks come from the server", async () => {
    const d = fresh();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const { GhuslKafanEditor } = await import("@/components/vorsorge/ghusl-kafan-editor");
    await serveUnreviewed(false);
    const off = render(<GhuslKafanEditor />);
    await screen.findByTestId("ghusl-rules-restricted");
    expect(off.container.textContent).not.toMatch(/nach allen Schulen|wie überliefert|fest vorgesehen/);
    off.unmount();
    await serveUnreviewed(true);
    const on = render(<GhuslKafanEditor />);
    await screen.findByTestId("ghusl-rules");
    // Quellenprüfung v3: washerWife names its source instead of "möglich nach allen Schulen".
    expect(on.container.textContent).toContain("nach Ibn al-Munḏir Konsens (al-Muġnī, Bd. 2, S. 390)");
    expect(on.container.textContent).toContain("Kampfer – wie überliefert (Ṣaḥīḥ al-Buḫārī 1253)");
  });
});

describe("Low findings", () => {
  it("N1: a typed name that looks like a secret is withheld in print and cannot be added", async () => {
    const d = fresh();
    d.janazahWishes.wishes = { ...normalizeJanazahStructured({})!, notifyPeople: [{ name: "PIN: 1234" }] };
    const doc = JSON.stringify(buildJanazah(d));
    expect(doc).not.toContain("1234");
    expect(doc).toContain(SECRET_WITHHELD);
    useAmanahStore.setState({ ...fresh(), saveStatus: "idle" });
    const { JanazahNotifyEditor } = await import("@/components/vorsorge/janazah-wishes-editors");
    await serveUnreviewed(false);
    render(<JanazahNotifyEditor />);
    fireEvent.change(screen.getByTestId("janazah-notify-people-typed"), { target: { value: "Passwort: Sonne123" } });
    expect((screen.getByRole("button", { name: "Hinzufügen" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("N6: exclusive options also hold for imported data", () => {
    expect(normalizeGhuslKafanStructured({ presence: ["team_only", "trusted_helper"] })!.presence).toEqual(["team_only"]);
    expect(normalizeJanazahStructured({ notifyWays: ["personal", "inner_circle"] })!.notifyWays).toEqual(["inner_circle"]);
  });
  it("N7: debts of an unknown kind stay visible; missing texts become empty text", () => {
    const d = fresh();
    d.debtsAmanah = normalizeDebts([{ id: "x", type: "mystery", priority: "low" }]);
    expect(d.debtsAmanah[0]).toMatchObject({ description: "", person: "" });
    expect(JSON.stringify(buildSchulden(d))).toContain("Sonstige Einträge");
  });
  it("N14a: prototype keys are no federal state or country", () => {
    for (const bad of ["constructor", "__proto__", "toString"]) {
      expect(parseChecklistTarget(new URLSearchParams({ kind: "germany", bundesland: bad }))).toBeNull();
      expect(parseChecklistTarget(new URLSearchParams({ kind: "repatriation", country: bad }))).toBeNull();
    }
  });
  it("M3 switch: the person can include debts and donations in the Janazah document", async () => {
    useAmanahStore.setState({ ...fresh(), saveStatus: "idle" });
    const { EstatePrintChoice } = await import("@/components/vorsorge/janazah-wishes-editors");
    render(<EstatePrintChoice />);
    const box = screen.getByTestId("janazah-estate-print-input") as HTMLInputElement;
    expect(box.checked).toBe(false);
    act(() => {
      fireEvent.click(box);
    });
    expect(useAmanahStore.getState().janazahWishes.wishes!.includeEstateInPrint).toBe(true);
  });
});
