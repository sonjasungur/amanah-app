import { spawn } from "child_process";
import { createServer } from "http";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasProductionMarkers, isEditorialPreviewEnabled, isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { SAVE_FAILURE_MESSAGES } from "@/lib/storage/types";
import { translations } from "@/lib/i18n/translations";
import { validateStagingEnv } from "../../scripts/validate-staging-env.mjs";
import { validateProductionEnv } from "../../scripts/validate-production-env.mjs";

// Owner order 05.12.2026: article review on staging again, and M5 guidance for securing open entries.
const env = (values: Record<string, string>) => ({ NODE_ENV: "production", ...values }) as unknown as NodeJS.ProcessEnv;
const STAGING_DB = "postgresql://amanah_staging:x@postgres:5432/amanah_staging";

describe("staging address without 'staging' in its name", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is accepted exactly, with the staging database", () => {
    expect(hasProductionMarkers(env({ DATABASE_URL: STAGING_DB, NEXT_PUBLIC_SITE_URL: "https://amanah-test.mscisystems.com" }))).toBe(false);
  });

  it.each([
    "https://mscisystems.com",
    "https://amanah.mscisystems.com",
    "https://x.amanah-test.mscisystems.com",
    "https://amanah-test.mscisystems.com.example.org",
    "https://wasiyya.de",
  ])("%s stays a production marker", (url) => {
    expect(hasProductionMarkers(env({ DATABASE_URL: STAGING_DB, NEXT_PUBLIC_SITE_URL: url }))).toBe(true);
  });

  it("does not outweigh the production database or a second, foreign address", () => {
    const url = "https://amanah-test.mscisystems.com";
    expect(hasProductionMarkers(env({ DATABASE_URL: "postgresql://amanah:x@postgres:5432/amanah", NEXT_PUBLIC_SITE_URL: url }))).toBe(true);
    expect(hasProductionMarkers(env({ DATABASE_URL: STAGING_DB, NEXT_PUBLIC_SITE_URL: url, NEXT_PUBLIC_APP_URL: "https://wasiyya.de" }))).toBe(true);
  });

  it("opens preview and review pages only with the switch", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AMANAH_DEPLOYMENT_ENV", "staging");
    vi.stubEnv("DATABASE_URL", STAGING_DB);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://amanah-test.mscisystems.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("AMANAH_INTERNAL_TOOLS", "");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "false");
    expect(isEditorialPreviewEnabled()).toBe(false);
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
    expect(isKnowledgePreviewEnabled()).toBe(true);
    expect(isEditorialPreviewEnabled()).toBe(true);
  });

  it("the staging check accepts the preview switch with a warning; the production check still refuses it", () => {
    const values = env({ AMANAH_KNOWLEDGE_PREVIEW: "true" });
    const staging = validateStagingEnv(values);
    expect(staging.errors.join(" ")).not.toContain("AMANAH_KNOWLEDGE_PREVIEW");
    expect(staging.warnings.join(" ")).toContain("AMANAH_KNOWLEDGE_PREVIEW=true");
    expect(validateProductionEnv(values).errors.join(" ")).toContain("AMANAH_KNOWLEDGE_PREVIEW must not be enabled in production");
  });
});

describe("M5: securing open entries", () => {
  it("a refused save says how to secure the entries before reloading and warns about the full import", () => {
    expect(SAVE_FAILURE_MESSAGES.rejected).toContain("Bevor du neu lädst oder den Tab schließt");
    expect(SAVE_FAILURE_MESSAGES.rejected).toContain("Vollständige Sicherung (JSON)");
    expect(SAVE_FAILURE_MESSAGES.rejected).toContain("überschreiben");
  });

  it("the conflict card texts and the import question name the risk", () => {
    expect(translations.de["folderConflict.steps"]).toContain("einzeln");
    expect(translations.de["folderConflict.importWarning"]).toContain("kann den neueren Stand im Konto überschreiben");
    expect(translations.en["folderConflict.importWarning"]).toContain("overwrite the newer state");
    expect(translations.de["storage.importConfirm"]).toContain("gehen neuere Angaben verloren");
  });
});

/** Runs the staging security check against a stand-in that answers with the given status per path. */
async function securityCheck(status: (host: string, path: string) => number, extra: Record<string, string>) {
  const server = createServer((req, res) => res.writeHead(status(String(req.headers.host).split(":")[0], req.url ?? "/")).end());
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  try {
    return await new Promise<string>((done) => {
      const child = spawn("bash", ["scripts/staging-security-check.sh"], {
        env: { PATH: process.env.PATH ?? "", BASE_URL: `http://127.0.0.1:${port}`, ...(extra.PUBLIC ? { PUBLIC_URL: `http://localhost:${port}` } : {}), ...extra } as unknown as NodeJS.ProcessEnv,
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("close", () => done(out));
    });
  } finally {
    server.close();
  }
}

describe("staging security check and the article review", () => {
  const protectedPublic = (host: string, path: string) => (host === "localhost" ? 401 : path === "/wissen/redaktion" ? 200 : 404);

  it("switch off: the review page must not be reachable", async () => {
    expect(await securityCheck(protectedPublic, {})).toContain("FAIL internal page /wissen/redaktion answered 200");
  });

  it("switch on: reachable inside, password required on the public address", async () => {
    const out = await securityCheck(protectedPublic, { EXPECT_ARTICLE_REVIEW: "true", PUBLIC: "1" });
    expect(out).toContain("OK   article review reachable (preview switch on)");
    expect(out).toContain("OK   public /wissen/redaktion needs the password");
    expect(out).toContain("OK   public /wissen/zentrum needs the password");
    expect(out).not.toContain("FAIL internal page");
  });

  it("switch on without password protection or without a public address: fails", async () => {
    const open = await securityCheck(() => 200, { EXPECT_ARTICLE_REVIEW: "true", PUBLIC: "1" });
    expect(open).toContain("FAIL public /wissen/redaktion answered 200 without password (must be 401)");
    expect(await securityCheck(protectedPublic, { EXPECT_ARTICLE_REVIEW: "true" })).toContain("FAIL article review is on, but no PUBLIC_URL");
  });
});
