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
