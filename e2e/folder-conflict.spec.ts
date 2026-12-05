/**
 * Owner order D1/K1: an outdated tab overwrites nothing, keeps its entries and says so; "saved" only
 * after the account confirmed. Two real tabs against a real server. API-mode build
 * (SECURITY_API_E2E=true, see security-session.spec.ts); synthetic account, outbox mail.
 */
import { expect, test, type Page } from "@playwright/test";

test.skip(process.env.SECURITY_API_E2E !== "true", "Requires an API-mode build (SECURITY_API_E2E=true)");

async function registerAndConsent(page: Page) {
  const email = `conflict-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.invalid`;
  await page.goto("/register");
  await page.getByPlaceholder("name@beispiel.de").fill(email);
  await page.getByPlaceholder("••••••••").fill("e2e-passwort-1");
  await page.getByRole("button", { name: "Registrieren" }).click();
  await expect(page.getByTestId("auth-check-email")).toBeVisible();
  let link = "";
  await expect
    .poll(async () => {
      const { messages } = (await (await page.context().request.get(`/api/dev/outbox?to=${encodeURIComponent(email)}`)).json()) as {
        messages: { kind: string; text: string }[];
      };
      link = messages.filter((m) => m.kind === "verify_email").at(-1)?.text.match(/https?:\/\/\S+token=\S+/)?.[0] ?? "";
      return link;
    })
    .not.toBe("");
  await page.goto(link);
  await page.getByTestId("consent-checkbox").check();
  await page.getByTestId("consent-submit").click();
  await expect(page.getByTestId("consent-gate")).toHaveCount(0);
}

interface Card {
  name: string;
  familyDoctor: string;
}
const account = async (page: Page) => ((await (await page.context().request.get("/api/amanah")).json()) as { data: { emergencyCard: Card } }).data;
const accountCard = async (page: Page) => (await account(page)).emergencyCard;

/** Types into a protected field and leaves it, which stores it (owner order 01.12.2026). */
async function enter(page: Page, label: string, value: string) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(value);
  await field.blur();
}

async function openCard(page: Page, expectedName: string) {
  await page.goto("/dashboard/notfallkarte");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(expectedName);
}

/** Two tabs of one account that both read the same state. */
async function twoTabs(first: Page) {
  await registerAndConsent(first);
  await openCard(first, "");
  await enter(first, "Name", "Gemeinsam");
  await expect.poll(async () => (await accountCard(first)).name).toBe("Gemeinsam");
  const second = await first.context().newPage();
  await openCard(second, "Gemeinsam");
  return second;
}

test("two tabs: the outdated one overwrites nothing, keeps its entry and can take the account state", async ({ page }) => {
  const second = await twoTabs(page);
  await enter(second, "Name", "Neuer aus Tab zwei");
  await expect.poll(async () => (await accountCard(second)).name).toBe("Neuer aus Tab zwei");

  await enter(page, "Hausarzt", "Nur in Tab eins");
  await expect(page.getByTestId("folder-conflict")).toBeVisible();
  expect(await accountCard(page)).toMatchObject({ name: "Neuer aus Tab zwei", familyDoctor: "" });
  await expect(page.getByLabel("Hausarzt", { exact: true })).toHaveValue("Nur in Tab eins");

  // A reload keeps both sides.
  await page.reload();
  await expect(page.getByTestId("folder-conflict")).toBeVisible();
  await expect(page.getByLabel("Hausarzt", { exact: true })).toHaveValue("Nur in Tab eins");
  expect(await accountCard(page)).toMatchObject({ name: "Neuer aus Tab zwei", familyDoctor: "" });

  const download = page.waitForEvent("download");
  await page.getByTestId("folder-conflict-download").click();
  await download;

  // Declined: nothing changes.
  page.once("dialog", (d) => void d.dismiss());
  await page.getByTestId("folder-conflict-load").click();
  await expect(page.getByLabel("Hausarzt", { exact: true })).toHaveValue("Nur in Tab eins");

  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("folder-conflict-load").click();
  await expect(page.getByTestId("folder-conflict")).toHaveCount(0);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Neuer aus Tab zwei");
  await enter(page, "Hausarzt", "Danach gespeichert");
  await expect.poll(async () => (await accountCard(page)).familyDoctor).toBe("Danach gespeichert");
  await second.close();
});

test("typed text in a protected field is shown as not saved yet until it is stored", async ({ page }) => {
  await registerAndConsent(page);
  await openCard(page, "");
  await page.getByLabel("Hausarzt", { exact: true }).fill("Noch im Feld");
  await expect(page.getByText("Noch nicht gespeichert").filter({ visible: true }).first()).toBeVisible();
  await page.getByLabel("Hausarzt", { exact: true }).blur();
  await expect.poll(async () => (await accountCard(page)).familyDoctor).toBe("Noch im Feld");
  await expect(page.getByText("Noch nicht gespeichert").filter({ visible: true })).toHaveCount(0);
});

test("file import in an outdated tab: reported as not saved, the account keeps its newer state", async ({ page }) => {
  const second = await twoTabs(page);
  await page.goto("/dashboard/einstellungen");
  const input = page.locator('[data-testid="storage-controls"] input[type="file"]');
  await expect(input).toHaveCount(1);
  const data = await account(page);
  const file = { schemaVersion: 3, exportedAt: new Date().toISOString(), data: { ...data, emergencyCard: { ...data.emergencyCard, name: "Aus der Datei" } } };
  await enter(second, "Name", "Neuer aus Tab zwei");
  await expect.poll(async () => (await accountCard(second)).name).toBe("Neuer aus Tab zwei");

  const messages: string[] = [];
  page.on("dialog", (d) => {
    messages.push(d.message());
    void d.accept();
  });
  await input.setInputFiles({ name: "sicherung.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await expect.poll(() => messages.at(-1)).toContain("noch nicht gespeichert");
  await expect(page.getByTestId("folder-conflict")).toBeVisible();
  expect((await accountCard(page)).name).toBe("Neuer aus Tab zwei");
  await second.close();
});

test("guided entry reports saved only after the account confirmed", async ({ page }) => {
  await registerAndConsent(page);
  await page.route("**/api/amanah", async (route) => {
    if (route.request().method() === "PUT") await route.abort("connectionfailed");
    else await route.fallback();
  });
  await page.goto("/dashboard/ausfuellen");
  const answer = page.getByRole("textbox").first();
  await answer.fill("Amina Beispiel");
  await page.getByRole("button", { name: "Antwort speichern und weiter" }).click();
  await expect(page.getByText("Angabe übernommen – noch nicht gespeichert.")).toBeVisible();
  await expect(page.getByText("Angabe gespeichert.", { exact: true })).toHaveCount(0);

  await page.unroute("**/api/amanah");
  await answer.fill("0176 1234567"); // the second question asks for a phone number
  await page.getByRole("button", { name: "Antwort speichern und weiter" }).click();
  await expect(page.getByText("Angabe gespeichert.", { exact: true })).toBeVisible();
  // The confirmed save carries the earlier, not yet stored answer with it.
  await expect.poll(async () => JSON.stringify(await account(page))).toContain("1234567");
  expect(JSON.stringify(await account(page))).toContain("Amina Beispiel");
});
