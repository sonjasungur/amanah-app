import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { getAiConsent, revokeAiConsent, setAiConsent } from "@/lib/ai/consent-client";

const ROOT = join(process.cwd());

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

describe("family message consent hardening", () => {
  it("family page no longer hardcodes consentGranted: true", () => {
    const file = read("src/app/dashboard/familie/page.tsx");
    expect(file).not.toContain("consentGranted: true");
    expect(file).toContain("getAiConsent()");
  });

  it("checks consent before triggering fetch", () => {
    const file = read("src/app/dashboard/familie/page.tsx");
    expect(file).toContain("if (!consentGranted)");
    expect(file).toContain("setConsentMissing(true)");
    expect(file).toContain("body: JSON.stringify({");
  });

  it("stores and revokes consent in localStorage", () => {
    localStorage.removeItem("amanah-ai-consent");
    expect(getAiConsent()).toBeNull();
    setAiConsent("granted");
    expect(getAiConsent()).toBe("granted");
    revokeAiConsent();
    expect(getAiConsent()).toBeNull();
  });
});

describe("controlled public error pages", () => {
  it("has app not-found page with actions", () => {
    const file = read("src/app/not-found.tsx");
    expect(file).toContain('href="/"');
    expect(file).toContain('href="/dashboard"');
    expect(file).toContain("error.notFound.title");
  });

  it("has app error boundary with retry and safe links", () => {
    const file = read("src/app/error.tsx");
    expect(file).toContain("unstable_retry");
    expect(file).toContain("error.runtime.retry");
    expect(file).toContain('href="/"');
    expect(file).toContain('href="/dashboard"');
  });
});

describe("public content hardening", () => {
  it("production knowledge requires a documented review", () => {
    const entries = read("src/lib/knowledge/entries.ts");
    expect(entries).toContain("return getAllEntries().filter(isProductionSafe);");
  });

  it("public wissen page uses reviewed-only topic source", () => {
    const wissen = read("src/app/wissen/page.tsx") + read("src/components/wissen/wissen-hub-view.tsx");
    expect(wissen).toContain("getPublicWissenTopics");
    expect(wissen).toContain("Wissensbereich in Vorbereitung");
  });

  it("public bestatter data remains empty", () => {
    const bestatterData = read("src/lib/mock/funeral-partners.ts");
    expect(bestatterData).toContain("funeralPartners: FuneralPartner[] = []");
    const bestatterPage = read("src/app/bestatter/page.tsx");
    expect(bestatterPage).toContain("In Vorbereitung");
    expect(bestatterPage).toContain("keine Einträge");
  });
});

describe("deployment source safety checks", () => {
  it("has explicit GitHub remote URL validation script", () => {
    const script = read("scripts/verify-deploy-remote.sh");
    expect(script).toMatch(/EXPECTED_REPO_SHA256="[0-9a-f]{64}"/);
    expect(script).toContain("Refusing deployment");
  });

  it("runs remote validation from deploy preflight", () => {
    const preflight = read("scripts/deploy-preflight.sh");
    expect(preflight).toContain("./scripts/verify-deploy-remote.sh");
  });
});

describe("release validator modes", () => {
  const baseEnv = {
    ...process.env,
    NEXT_PUBLIC_AUTH_MODE: "api",
    NEXT_PUBLIC_STORAGE_MODE: "api",
    AMANAH_SERVER_STORAGE: "postgres",
    AMANAH_PUBLIC_REGISTRATION_ENABLED: "false",
    NEXT_PUBLIC_AMANAH_PUBLIC_REGISTRATION_ENABLED: "false",
    AMANAH_AI_ENABLED: "false",
    NEXT_PUBLIC_AMANAH_AI_ENABLED: "false",
    // T-2: an AI key inherited from the developer shell must not leak into the production check.
    OPENAI_API_KEY: "",
    NEXT_PUBLIC_SITE_URL: "https://example.test",
    NEXT_PUBLIC_APP_URL: "https://example.test",
    DATABASE_URL: "postgresql://amanah:supersecretlongpass@postgres:5432/amanah?schema=public",
    SESSION_SECRET: "x".repeat(40),
    POSTGRES_PASSWORD: "supersecretlongpass",
    // Test-only data key (32 bytes of 0x02), never a real key.
    AMANAH_DATA_KEYS: `t1:${Buffer.alloc(32, 2).toString("base64")}`,
    AMANAH_DATA_KEY_ACTIVE: "t1",
  };

  it("fails without data encryption keys", () => {
    const res = spawnSync("node", ["scripts/validate-release.mjs", "--mode=private-review"], {
      cwd: ROOT,
      env: { ...baseEnv, AMANAH_DATA_KEYS: "" },
      encoding: "utf8",
    });
    expect(res.status).not.toBe(0);
  });

  it("private-review mode passes with safe technical env values", () => {
    const res = spawnSync("node", ["scripts/validate-release.mjs", "--mode=private-review"], {
      cwd: ROOT,
      env: baseEnv,
      encoding: "utf8",
    });
    expect(res.status).toBe(0);
  });

  it("public-release mode stays blocked while a binding approval is missing", () => {
    const res = spawnSync("node", ["scripts/validate-release.mjs", "--mode=public-release"], {
      cwd: ROOT,
      env: baseEnv,
      encoding: "utf8",
    });
    expect(res.status).toBe(1);
    for (const id of ["datenschutz", "recht", "religion", "medizin", "nutzungsrechte", "smartphone"]) {
      expect(res.stderr).toContain(`Freigabe fehlt: ${id}`);
    }
  });

  it("public registration needs a real mail provider, also in a release", () => {
    const run = (extra: Record<string, string>) =>
      spawnSync("node", ["scripts/validate-release.mjs", "--mode=public-release"], {
        cwd: ROOT,
        env: { ...baseEnv, AMANAH_PUBLIC_REGISTRATION_ENABLED: "true", NEXT_PUBLIC_AMANAH_PUBLIC_REGISTRATION_ENABLED: "true", ...extra },
        encoding: "utf8",
      }).stderr;
    expect(run({ AMANAH_MAIL_TRANSPORT: "disabled" })).toContain("Registration needs a configured mail provider");
    expect(run({ AMANAH_MAIL_TRANSPORT: "outbox" })).toContain("Registration needs a configured mail provider");
    expect(run({ AMANAH_MAIL_TRANSPORT: "brevo" })).not.toContain("Registration needs a configured mail provider");
  });

  it("public-pilot mode passes with complete legal operator details", () => {
    const res = spawnSync("node", ["scripts/validate-release.mjs", "--mode=public-pilot"], {
      cwd: ROOT,
      env: baseEnv,
      encoding: "utf8",
    });
    expect(res.status).toBe(0);
  });
});

describe("legal contact consistency", () => {
  it("imprint source contains final operator details", () => {
    const imprint = read("src/lib/legal/imprint.ts");
    expect(imprint).toContain("MSC Engineering GmbH");
    expect(imprint).toContain("Karlstraße 14");
    expect(imprint).toContain("74336 Brackenheim");
    expect(imprint).toContain('email: "kontakt@wasiyya.de"');
    expect(imprint).toContain('privacyEmail: "datenschutz@wasiyya.de"');
    expect(imprint).toContain("HRB 738249");
    expect(imprint).not.toContain("launchBlocker");
  });

  it("privacy page uses central imprint contact", () => {
    const privacy = read("src/app/datenschutz/page.tsx");
    expect(privacy).toContain("IMPRINT.operatorLegalName");
    expect(privacy).toContain("mailto:${IMPRINT.privacyEmail}");
    expect(privacy).not.toContain("datenschutz@amanahordner.de");
  });
});
