import { readFileSync } from "fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getBillingMode, isBillingEnforced } from "@/lib/billing/config";
import { validateProductionEnv as validateTs } from "@/lib/server/production-config";
import { validateProductionEnv as validateMjs } from "../../scripts/validate-production-env.mjs";

// Fable Punkt 6 (01.12.2026): 6-H1, 6-M2, 6-M3, 6-M4, 4-M2.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("6-H1 /api/billing/status publishes no catalog and no price", () => {
  it("payments disabled: only { enabled: false }", async () => {
    vi.stubEnv("AMANAH_BILLING_MODE", "disabled");
    const { GET } = await import("@/app/api/billing/status/route");
    const res = await GET(new Request("http://localhost/api/billing/status"));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ enabled: false });
    expect(text).not.toMatch(/3900|Plus|Kooperation|testPrice|products/);
  });

  it("test mode, not signed in: no catalog", async () => {
    vi.stubEnv("AMANAH_BILLING_MODE", "sandbox");
    const { GET } = await import("@/app/api/billing/status/route");
    const body = await (await GET(new Request("http://localhost/api/billing/status"))).json();
    expect(body.enabled).toBe(true);
    expect(body.products).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/3900|Kooperation/);
  });

  it("in production the mode is always disabled, whatever the switch says", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AMANAH_SERVER_STORAGE", "postgres");
    vi.stubEnv("DATABASE_URL", "postgresql://a:b@postgres:5432/amanah");
    vi.stubEnv("AMANAH_BILLING_MODE", "sandbox");
    const { GET } = await import("@/app/api/billing/status/route");
    expect(await (await GET(new Request("http://localhost/api/billing/status"))).json()).toEqual({ enabled: false });
  });
});

describe("6-M3 test payments need the explicit staging approval; the server decides", () => {
  const staging = { NODE_ENV: "production", AMANAH_DEPLOYMENT_ENV: "staging", AMANAH_BILLING_MODE: "sandbox" };
  it("staging without approval: disabled", () => {
    expect(getBillingMode(env(staging))).toBe("disabled");
    expect(getBillingMode(env({ ...staging, AMANAH_BILLING_TEST_APPROVED: "false" }))).toBe("disabled");
  });
  it("staging with approval: the configured test mode", () => {
    expect(getBillingMode(env({ ...staging, AMANAH_BILLING_TEST_APPROVED: "true" }))).toBe("sandbox");
    expect(getBillingMode(env({ ...staging, AMANAH_BILLING_MODE: "stripe_test", AMANAH_BILLING_TEST_APPROVED: "true" }))).toBe("stripe_test");
  });
  it("production, also behind a staging label on production data: never a test mode", () => {
    const prod = { NODE_ENV: "production", AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: "postgresql://a:b@postgres:5432/amanah" };
    expect(getBillingMode(env({ ...prod, AMANAH_BILLING_MODE: "sandbox", AMANAH_BILLING_TEST_APPROVED: "true" }))).toBe("disabled");
    // a local production build without server storage (browser E2E, no customer data) keeps its configuration
    expect(getBillingMode(env({ NODE_ENV: "production", AMANAH_BILLING_MODE: "sandbox" }))).toBe("sandbox");
    expect(
      getBillingMode(env({ ...staging, AMANAH_BILLING_TEST_APPROVED: "true", AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: "postgresql://a:b@postgres:5432/amanah" })),
    ).toBe("disabled");
  });
  it("the staging compose file defaults to disabled", () => {
    const compose = readFileSync("docker-compose.staging.yml", "utf8");
    expect(compose).toContain("AMANAH_BILLING_MODE: ${AMANAH_BILLING_MODE:-disabled}");
    expect(compose).toContain("AMANAH_BILLING_TEST_APPROVED: ${AMANAH_BILLING_TEST_APPROVED:-false}");
  });
});

describe("6-M2 no package lock and no price text in production", () => {
  it("deploy checks reject AMANAH_BILLING_ENFORCE=true", () => {
    for (const validate of [validateTs, validateMjs as typeof validateTs]) {
      const r = validate(env({ AMANAH_BILLING_ENFORCE: "true", AMANAH_PLUS_LAUNCH_AT: "2026-12-01" }));
      expect(r.errors).toContain("AMANAH_BILLING_ENFORCE=true is not allowed in production (no purchase is possible)");
    }
  });
  it("runtime: never enforced in production", () => {
    expect(
      isBillingEnforced(env({ NODE_ENV: "production", AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: "postgresql://a:b@postgres:5432/amanah", AMANAH_BILLING_ENFORCE: "true" })),
    ).toBe(false);
    expect(isBillingEnforced(env({ NODE_ENV: "test", AMANAH_BILLING_ENFORCE: "true" }))).toBe(true);
  });
  it("the package notice names no price and no old package name", () => {
    const gate = readFileSync("src/components/billing/plus-gate.tsx", "utf8");
    expect(gate).not.toMatch(/€|formatPrice|getTestPriceCents|Vorsorge Plus \(/);
  });
});

describe("6-M4 / 4-M2 free scope as in Leistungsmatrix v2", () => {
  // Fable NP-N5: the approved wording of Leistungsmatrix v2 is "islamisches Wissen" (the knowledge centre is public only after review)
  const FREE = "Vorsorge-Check, Notfallkarte, einfache Vermögensübersicht, Familiengespräch und islamisches Wissen";
  it("/preise names the free scope instead of a promise to existing accounts", () => {
    const preise = readFileSync("src/app/preise/page.tsx", "utf8");
    expect(preise).not.toContain("Bestehende Konten behalten");
    expect(preise).toContain(FREE);
  });
  it("topic pages no longer say every linked area is free", () => {
    const topic = readFileSync("src/components/marketing/topic-page.tsx", "utf8");
    expect(topic).not.toContain("Kostenlos mit einem Konto.");
    expect(topic).toContain(FREE);
    expect(topic).not.toContain("das Wissenszentrum");
    expect(topic).toContain("andere Bereiche können später zu einem Paket gehören");
  });
});
