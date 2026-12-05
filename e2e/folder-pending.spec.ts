/**
 * Until the account folder arrived, no form is offered: an entry made on the still empty fields would
 * replace its whole section in the account. API-mode build, /api calls mocked (PHASE2_API_TESTS=true).
 */
import { test, expect } from "@playwright/test";

test.skip(process.env.PHASE2_API_TESTS !== "true", "Requires an API-mode build (PHASE2_API_TESTS=true)");

const SESSION = { token: "t-pending", expiresAt: new Date(Date.now() + 86_400_000).toISOString(), user: { id: "u-pending", email: "pending@amanah.test", name: "Pending", createdAt: "2026-01-01T00:00:00.000Z" } };
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const FOLDER = { writeScope: "full", data: { schemaVersion: 3, emergencyCard: { name: "Konto Name", allergies: "Penicillin", medications: "Marcumar" } } };

test("slow account folder: no form until it arrived, then an edit keeps the other account fields", async ({ page }) => {
  let release!: () => void;
  const folderArrives = new Promise<void>((resolve) => (release = resolve));
  const puts: { emergencyCard: Record<string, string> }[] = [];
  await page.addInitScript((s) => localStorage.setItem("amanah-auth-session", JSON.stringify(s)), SESSION);
  await page.route("**/api/auth/me", (r) => r.fulfill(json({ session: SESSION })));
  await page.route("**/api/consent", (r) => r.fulfill(json({ status: { sensitive_folder_storage: { granted: true } } })));
  await page.route("**/api/amanah", async (r) => {
    if (r.request().method() !== "GET") {
      puts.push(r.request().postDataJSON());
      return r.fulfill(json({}));
    }
    await folderArrives;
    return r.fulfill(json(FOLDER));
  });
  await page.goto("/dashboard/notfallkarte");
  await expect(page.getByTestId("folder-loading")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Hausarzt")).toHaveCount(0);
  expect(puts).toHaveLength(0);
  release();
  await expect(page.getByLabel("Allergien")).toHaveValue("Penicillin");
  const doctor = page.getByLabel("Hausarzt");
  await doctor.fill("Dr. Neu");
  await doctor.blur();
  await expect.poll(() => puts.at(-1)?.emergencyCard.familyDoctor).toBe("Dr. Neu");
  expect(puts.at(-1)?.emergencyCard).toMatchObject({ name: "Konto Name", allergies: "Penicillin", medications: "Marcumar" });
});
