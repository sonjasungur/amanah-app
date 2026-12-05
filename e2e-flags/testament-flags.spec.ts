import { expect, test, type Page } from "@playwright/test";

/**
 * Runs only against the isolated build (npm run build:e2e:flags): both locked flags are on.
 * Even then the rule set is unreviewed, so no share may appear, and the subject areas religion and recht are not
 * released (src/lib/release/islamische-inhalte.json), so every unreviewed legal or religious hint shows only the
 * neutral replacement text (Owner 02.12.2026).
 */
const ERSATZ = "Hinweis zur rechtlichen Einordnung folgt nach Prüfung.";
const ANSWERS = {
  inheritanceProfile: { married: true, spouseAlive: true, sons: 1, daughters: 1, siblings: false, stepchildren: false, fosterChildren: false, nonMuslimRelatives: false, desiredWasiyyah: "alles an meinen Sohn" },
  assets: [{ id: "a1", type: "bank", description: "Girokonto Testbank", locationHint: "Ordner im Flur", approximateValue: "12345", notes: "Geheime Notiz" }],
  testamentPreparation: {
    currentStep: 0,
    legalFacts: { maritalStatus: "verheiratet", differentReligionRelatives: "nein" },
    islamicModel: {
      wantsIslamicDistribution: "ja",
      ownGender: "male",
      fatherAlive: "nein",
      motherAlive: "nein",
      grandparentsAlive: "nein",
      grandchildrenViaDeceasedSon: "nein",
      halfSiblings: "nein",
      adoptedChildren: "nein",
      moreThanOneSpouse: "nein",
      // Asked since AP22 B2-2; without them the summary lists missing answers instead of the locked model.
      hasChildren: "ja",
      expectedChild: "nein",
      unclearParentage: "nein",
      missingRelative: "nein",
      otherSpecialCircumstances: "nein",
    },
  },
};

async function seed(page: Page) {
  await page.addInitScript((state) => {
    if (!localStorage.getItem("seeded")) {
      localStorage.setItem("seeded", "1");
      localStorage.setItem("amanah-ordner-data", JSON.stringify({ state, version: 0 }));
    }
  }, ANSWERS);
}

async function openStep(page: Page, id: string) {
  await page.goto("/dashboard/testament/vorbereitung");
  const step = page.getByTestId(`preparation-step-${id}`);
  // Clicks before hydration do nothing, so keep going until the wanted step is reached.
  await expect(async () => {
    if (!(await step.isVisible())) await page.getByTestId("preparation-next").click({ timeout: 1000 });
    await expect(step).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [50], timeout: 25_000 });
}

async function goToSummary(page: Page) {
  const summary = page.getByTestId("preparation-summary");
  await expect(async () => {
    if (!(await summary.isVisible())) await page.getByTestId("preparation-next").click({ timeout: 1000 });
    await expect(summary).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [50], timeout: 25_000 });
}

test.describe("testament preparation with the development flag on", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page);
  });

  test("opens the questionnaire instead of the lock", async ({ page }) => {
    await page.goto("/dashboard/testament/vorbereitung");
    await expect(page.getByTestId("preparation-progress")).toBeVisible();
    await expect(page.getByTestId("testament-preparation-locked")).toHaveCount(0);
    await expect(page.getByText("Hier entsteht kein Testament.")).toBeVisible();
  });

  test("a wish can be added, edited and removed and stays non-binding", async ({ page }) => {
    await openStep(page, "bequests");
    const editor = page.getByTestId("bequest-editor");
    await expect(page.getByTestId("bequest-non-binding")).toContainText("Unverbindliche Wünsche zur fachlichen Prüfung");
    await expect(page.getByTestId("bequest-percent-note")).toHaveCount(0);

    await editor.getByLabel("Was?").selectOption("percent");
    await expect(page.getByTestId("bequest-percent-aussage")).toHaveText(ERSATZ);
    await expect(page.getByTestId("bequest-percent-note")).toContainText("klärt die Kanzlei");
    await editor.getByLabel("Anteil in Prozent").fill("10");
    await editor.getByLabel("Für wen?").fill("Moschee Test");
    await page.getByTestId("bequest-add").click();
    await expect(page.getByTestId("bequest-list")).toContainText("10 %");

    await page.getByRole("button", { name: "Wunsch für Moschee Test bearbeiten" }).click();
    await expect(editor.getByLabel("Anteil in Prozent")).toHaveValue("10");
    await editor.getByLabel("Anteil in Prozent").fill("12,5");
    await page.getByTestId("bequest-add").click();
    await expect(page.getByTestId("bequest-list").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("bequest-list")).toContainText("12,5 %");
    await expect(page.getByTestId("bequest-edit-cancel")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("bequest-list")).toContainText("12,5 %");

    await page.getByRole("button", { name: "Wunsch für Moschee Test entfernen" }).click();
    await expect(page.getByTestId("bequest-list")).toHaveCount(0);
  });

  test("the conversation paper keeps wishes, questions and inventory apart and shows no share", async ({ page }) => {
    await openStep(page, "bequests");
    const editor = page.getByTestId("bequest-editor");
    await editor.getByLabel("Was?").selectOption("percent");
    await editor.getByLabel("Anteil in Prozent").fill("20");
    await editor.getByLabel("Für wen?").fill("Moschee Test");
    await page.getByTestId("bequest-add").click();
    await goToSummary(page);

    const summary = page.getByTestId("preparation-summary");
    await expect(summary).toContainText("Gesprächsunterlage – kein Testament");
    await expect(page.getByTestId("bequest-summary")).toContainText("Unverbindliche Wünsche zur fachlichen Prüfung");
    await expect(page.getByTestId("bequest-percent-aussage")).toHaveText(ERSATZ);
    await expect(page.getByTestId("bequest-percent-note")).toContainText("klärt die Kanzlei");
    await expect(page.getByTestId("preparation-lawyer-questions")).not.toContainText("BGB");
    await expect(page.getByTestId("lawyer-norms-locked")).toContainText(ERSATZ);

    await expect(page.getByTestId("faraid-locked")).toContainText("gesperrt");
    await expect(page.getByTestId("faraid-model-result")).toHaveCount(0);
    await expect(page.getByTestId("bequest-scholar-questions")).toHaveCount(0);

    const annex = page.getByTestId("preparation-assets");
    await expect(annex).toContainText("Anlage: Vermögensbestandsaufnahme (keine Verfügung)");
    await expect(annex).toContainText("Girokonto Testbank");
    await expect(annex).toContainText("kein Testament");
    await expect(annex).not.toContainText("12345");
    await expect(annex).not.toContainText("Geheime Notiz");
    await expect(annex).not.toContainText("Moschee Test");
    await expect(page.getByTestId("bequest-summary")).not.toContainText("Girokonto");

    await page.emulateMedia({ media: "print" });
    await expect(annex).toBeVisible();
    await expect(annex.getByRole("link")).toBeHidden();
    await expect(page.getByRole("button", { name: "Antworten ändern" })).toBeHidden();
    await expect(page.getByTestId("plus-area-notice")).toBeHidden();
    await expect(page.getByText("Lokaler Demo-Modus")).toBeHidden();
    await expect(annex).toHaveCSS("break-before", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });

  test("the traffic light stays off with its flag alone: the subject areas are not released", async ({ page }) => {
    await page.goto("/dashboard/testament");
    await expect(page.getByTestId("inheritance-conversation-points")).toBeVisible();
    await expect(page.getByText(/Erste Hinweise:/)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Möglicher Konflikt mit festen Erbanteilen");
  });

  test("usage hints stay visible, legal statements show the replacement, and the steps stay usable (AB-3)", async ({ page }) => {
    await openStep(page, "citizenship");
    await expect(page.getByTestId("preparation-step-help")).toHaveText("Bitte alle nennen, z. B. „deutsch, türkisch“.");
    await expect(page.getByTestId("preparation-step-aussage")).toHaveText(ERSATZ);
    await page.getByLabel("Welche Staatsangehörigkeit(en) hast du?").fill("deutsch, türkisch");
    await page.getByTestId("preparation-next").click();
    await expect(page.getByTestId("preparation-step-residence")).toBeVisible();
    await expect(page.getByTestId("preparation-step-aussage")).toHaveText(ERSATZ);
    await page.getByRole("button", { name: "In Deutschland" }).click();
    await expect(page.getByTestId("preparation-step-existingWill")).toBeVisible();
    // Saved: after a reload the questionnaire resumes at the same step, and going back shows the answer.
    await page.reload();
    await expect(page.getByTestId("preparation-step-existingWill")).toBeVisible();
    await expect(async () => {
      if (!(await page.getByTestId("preparation-step-citizenship").isVisible())) await page.getByRole("button", { name: "Zurück" }).click({ timeout: 1000 });
      await expect(page.getByTestId("preparation-step-citizenship")).toBeVisible({ timeout: 100 });
    }).toPass({ intervals: [50], timeout: 15_000 });
    await expect(page.getByLabel("Welche Staatsangehörigkeit(en) hast du?")).toHaveValue("deutsch, türkisch");

    await openStep(page, "jointWill");
    await expect(page.getByTestId("preparation-step-help")).toContainText("klärt die Kanzlei");
    await expect(page.getByTestId("preparation-step-aussage")).toHaveText(ERSATZ);
    await expect(page.locator("body")).not.toContainText("können dich binden");
  });

  test("the inheritance profile form stays usable without the traffic light (AB-3)", async ({ page }) => {
    await page.goto("/dashboard/testament");
    const note = page.getByLabel(/Notizen zur Waṣiyya/);
    // The server renders the field empty; input typed before the stored value appears is replaced by it.
    await expect(note).toHaveValue("alles an meinen Sohn");
    await note.fill("Ein Drittel für die Moschee");
    // Protected text fields save on leaving the field.
    await note.blur();
    await expect(page.getByTestId("inheritance-conversation-points")).toContainText("Notizen zur Waṣiyya");
    await page.reload();
    await expect(page.getByLabel(/Notizen zur Waṣiyya/)).toHaveValue("Ein Drittel für die Moschee");
    await expect(page.getByTestId("inheritance-hints-request")).toHaveCount(0);
  });

  test("the traffic light route stays locked", async ({ request }) => {
    const res = await request.post("/api/testament/ampel", { data: {} });
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({ gesperrt: true });
  });

  test("the model calculation route stays locked", async ({ request }) => {
    const res = await request.post("/api/testament/modellrechnung", { data: { deceasedGender: "male" } });
    expect(res.status()).toBe(403);
    expect(await res.json()).toEqual({ gesperrt: true });
  });
});
