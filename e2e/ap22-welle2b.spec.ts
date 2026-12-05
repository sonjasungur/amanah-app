/**
 * AP22 Welle 2 Teil B, local mode: Janazah/Ghusl/Kafan/Gebet (EA-11/12/14), Bestattung mit
 * Checklisten (EA-13), Schulden & Amanah zentral (EA-16), Schreiben zum digitalen Nachlass (EA-18.3).
 * Old free texts stay visible; nothing is lost. The e2e server runs without the knowledge preview,
 * like production: unreviewed rule boxes, checklists and letter templates are not sent (owner rule);
 * the form choices stay usable. The preview state is covered by the unit tests (route handlers).
 */
import { test, expect, type Page } from "@playwright/test";

const KEY = "amanah-ordner-data";

async function seed(page: Page) {
  await page.addInitScript((key) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const state = {
      schemaVersion: 3,
      emergencyCard: { name: "Fatima Beispiel", birthDate: "1978-03-15" },
      familyMembers: [{ id: "p1", name: "Amina Beispiel", relation: "Schwester", relationType: "geschwister" }],
      janazahWishes: { ghusl: "Nach Sunna", peopleToNotify: "Ahmed, Sarah", burialGermany: true, debtsAmanahNotes: "Zakat 2024 offen" },
      ghuslKafan: { whoMayBePresent: "Meine Schwester" },
      burialPreference: { repatriationPreferred: true },
      debtsAmanah: [{ id: "d1", type: "debt_owed", description: "Darlehen von Amina", person: "Amina", priority: "high" }],
      digitalLegacy: [{ id: "n1", description: "", locationHint: "", category: "subscription", provider: { knownId: "netflix", name: "Netflix" }, reference: "Familienabo", treatments: ["cancel"], trustedPersonId: "p1" }],
    };
    localStorage.setItem(key, JSON.stringify({ state, version: 0 }));
  }, KEY);
}

const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").state, KEY);

test("EA-11: Ghusl & Kafan – rules as information, choice saved, old text kept", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/ghusl-kafan");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("ghusl-rules-restricted")).toBeVisible();
  await expect(page.getByTestId("ghusl-rules")).toHaveCount(0);
  await expect(page.getByTestId("ghusl-legacy")).toContainText("Nach Sunna");
  await expect(page.getByTestId("ghusl-legacy")).toContainText("Meine Schwester");
  await expect(async () => {
    await page.getByTestId("ghusl-washer-team").check();
    expect((await stored(page)).ghuslKafan?.wishes?.washer).toBe("team");
  }).toPass();
  expect((await stored(page)).janazahWishes.ghusl).toBe("Nach Sunna");
});

test("EA-12/14: prayer step with fixed hint, women never banned, contacts to notify", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/janazah?schritt=3");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("janazah-prayer-place-note")).toHaveText("Ort und Umstände können abweichen.");
  await expect(page.getByTestId("janazah-women-rules-restricted")).toBeVisible();
  await expect(page.getByTestId("janazah-women")).toBeVisible();
  await page.goto("/dashboard/janazah?schritt=1");
  await expect(page.getByTestId("janazah-notify-legacy")).toContainText("Ahmed, Sarah");
  await expect(async () => {
    await page.getByTestId("janazah-notify-people-member-p1").check();
    expect((await stored(page)).janazahWishes?.wishes?.notifyPeople?.[0]?.id).toBe("p1");
  }).toPass();
});

test("EA-13: contradiction shown; without preview no checklist entries are sent", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/bestattung");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("burial-conflict")).toBeVisible();
  await expect(page.getByTestId("burial-checklist-none")).toBeVisible();
  await expect(async () => {
    await page.getByTestId("burial-first-germany").check();
    await expect(page.getByTestId("burial-bundesland")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByTestId("burial-bundesland").selectOption("NW");
  await expect(page.getByTestId("burial-checklist-restricted")).toBeVisible();
  await expect(page.getByTestId("burial-checklist-entry")).toHaveCount(0);
  await expect(page.getByTestId("burial-legacy")).toContainText("Überführung bevorzugt?");
});

test("EA-16/15.2: Janazah reads debts centrally; debts page edits structured entries", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/janazah?schritt=5");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("obligations-reference")).toContainText("Darlehen von Amina");
  await expect(page.getByTestId("janazah-central-legacy")).toContainText("Zakat 2024 offen");
  await page.goto("/dashboard/schulden-amanah");
  await expect(page.getByTestId("debt-entry")).toHaveCount(1);
  await page.getByTestId("debt-description").fill("Kredit Auto");
  await page.getByTestId("debt-location").fill("PIN 123456");
  await expect(page.getByTestId("debt-error-locationHint")).toBeVisible();
  await expect(page.getByTestId("debt-save")).toBeDisabled();
});

test("EA-18.3: without preview no letter templates are offered", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/digitaler-nachlass");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("digital-entry")).toHaveCount(1);
  await expect(page.getByTestId("digital-letter-open")).toHaveCount(0);
  const res = await page.request.get("/api/digitaler-nachlass/vorlagen");
  expect(await res.json()).toEqual({ preview: false });
  const rules = await page.request.get("/api/vorsorge/regeln");
  expect(await rules.json()).toEqual({ preview: false });
});

test("Fable N2/M3/N9: secrets are not saved; estate print switch; central people and verifier", async ({ page }) => {
  await seed(page);
  await page.goto("/dashboard/ghusl-kafan");
  await page.waitForLoadState("networkidle");
  await expect(async () => {
    await page.getByTestId("ghusl-notes").fill("PIN 123456");
    await page.getByTestId("ghusl-notes").blur();
    await expect(page.getByTestId("guarded-text-blocked").first()).toContainText("Nicht gespeichert", { timeout: 1000 });
  }).toPass();
  expect((await stored(page)).ghuslKafan?.wishes?.ghuslNotes ?? "").not.toContain("123456");
  await page.goto("/dashboard/janazah?schritt=5");
  await expect(page.getByTestId("janazah-estate-print-input")).not.toBeChecked();
  await page.goto("/dashboard/barzakh");
  await expect(page.getByTestId("notify-reference")).toBeVisible();
  await page.goto("/dashboard/sadaqa-jariya");
  await expect(page.getByTestId("sadaqa-verifier")).toBeVisible();
});

test("Fable V1: a real tab switch in the middle of a number leaves no beginning stored", async ({ page, context }) => {
  await seed(page);
  await page.goto("/dashboard/ghusl-kafan");
  await page.waitForLoadState("networkidle");
  const notes = page.getByTestId("ghusl-notes");
  const notesValue = async () => (await stored(page)).ghuslKafan?.wishes?.ghuslNotes ?? "";
  const states: string[] = [];
  await page.exposeFunction("recordState", (s: string) => void states.push(s));
  await page.evaluate(() => {
    const w = window as unknown as { recordState: (s: string) => void };
    document.addEventListener("visibilitychange", () => w.recordState(`visibility:${document.visibilityState}`));
    window.addEventListener("blur", () => w.recordState("window:blur"));
  });

  await notes.click();
  await notes.pressSequentially("Karte 4111 1111 1111 111");
  // Real switch: the field loses focus, a second tab comes to the front, then back.
  await notes.blur();
  const other = await context.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  await expect.poll(notesValue).toBe("Karte 4111 1111 1111 111");
  await page.bringToFront();
  await other.close();

  await notes.click();
  await notes.press("End");
  await notes.pressSequentially("1");
  await notes.blur();
  await expect(page.getByTestId("guarded-text-blocked")).toContainText("Nicht gespeichert");
  await expect(page.getByTestId("guarded-text-trimmed")).toContainText("Nummernanfang entfernt");
  await expect(notes).toHaveValue("Karte 4111 1111 1111 1111");
  await expect.poll(notesValue).toBe("Karte ");
  test.info().annotations.push({ type: "events", description: states.join(", ") || "none" });
});
