import { describe, expect, it } from "vitest";
import { validateProductionEnv as validateTs } from "@/lib/server/production-config";
// @ts-expect-error -- plain ESM script without type declarations
import { validateProductionEnv as validateMjs } from "../../scripts/validate-production-env.mjs";

// T-2 (Owner 01.12.2026): keine KI-Verarbeitung von Kundendaten in Produktion.
// Beide Pruefungen (App und Deploy-Skript) muessen jede aktivierte KI-Konfiguration ABLEHNEN.

const validEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://amanah:supersecretlongpass@postgres:5432/amanah",
  SESSION_SECRET: "a".repeat(32),
  POSTGRES_PASSWORD: "supersecretlongpass",
  NEXT_PUBLIC_AUTH_MODE: "api",
  NEXT_PUBLIC_STORAGE_MODE: "api",
  AMANAH_SERVER_STORAGE: "postgres",
  AMANAH_AI_PROVIDER: "rules",
  AI_PROVIDER: "rules",
  AMANAH_AI_ENABLED: "false",
  NEXT_PUBLIC_AMANAH_AI_ENABLED: "false",
  AMANAH_EMBEDDING_PROVIDER: "none",
  AMANAH_KNOWLEDGE_RETRIEVAL: "keyword",
  OPENAI_API_KEY: "",
  NEXT_PUBLIC_SITE_URL: "https://amanah.de",
  // Test-only key (32 bytes of 0x01), never a real key.
  AMANAH_DATA_KEYS: `t1:${Buffer.alloc(32, 1).toString("base64")}`,
  AMANAH_DATA_KEY_ACTIVE: "t1",
};

type Validator = (env: NodeJS.ProcessEnv) => { valid: boolean; errors: string[]; warnings: string[] };
const validators: Array<[string, Validator]> = [
  ["production-config.ts", validateTs],
  ["validate-production-env.mjs", validateMjs as Validator],
];

const rejected: Array<[string, NodeJS.ProcessEnv]> = [
  ["provider openai with key", { AMANAH_AI_PROVIDER: "openai", OPENAI_API_KEY: "test-not-a-key" }],
  ["provider openai without key", { AMANAH_AI_PROVIDER: "openai" }],
  ["provider mock", { AMANAH_AI_PROVIDER: "mock" }],
  ["provider anthropic", { AMANAH_AI_PROVIDER: "anthropic" }],
  ["legacy AI_PROVIDER", { AI_PROVIDER: "openai" }],
  ["server flag", { AMANAH_AI_ENABLED: "true" }],
  ["server flag 1", { AMANAH_AI_ENABLED: "1" }],
  ["legacy flag", { AI_ENABLED: "true" }],
  ["client flag", { NEXT_PUBLIC_AMANAH_AI_ENABLED: "true" }],
  ["OpenAI key alone", { OPENAI_API_KEY: "test-not-a-key" }],
  ["Anthropic key", { ANTHROPIC_API_KEY: "test-not-a-key" }],
  ["generic AI key", { AMANAH_AI_API_KEY: "test-not-a-key" }],
  ["embedding provider", { AMANAH_EMBEDDING_PROVIDER: "openai" }],
  ["embedding retrieval", { AMANAH_KNOWLEDGE_RETRIEVAL: "hybrid" }],
];

describe.each(validators)("T-2 %s", (_name, validate) => {
  it("accepts the AI-free baseline (rules, flags false, no key)", () => {
    const r = validate(validEnv);
    expect(r.errors).toEqual([]);
    expect(r.valid).toBe(true);
  });

  it.each(["none", "disabled", "off", "rules", ""])("accepts provider '%s'", (provider) => {
    expect(validate({ ...validEnv, AMANAH_AI_PROVIDER: provider, AI_PROVIDER: provider }).valid).toBe(true);
  });

  it("accepts unset AI variables", () => {
    const env = { ...validEnv };
    for (const k of Object.keys(env)) if (/AI_|OPENAI|EMBEDDING|KNOWLEDGE_RETRIEVAL/.test(k)) delete env[k];
    expect(validate(env).valid).toBe(true);
  });

  it.each(rejected)("rejects %s as an error (not a warning)", (_label, patch) => {
    const r = validate({ ...validEnv, ...patch });
    expect(r.valid).toBe(false);
    expect(r.errors.some((e) => /AI|OPENAI|ANTHROPIC|EMBEDDING|RETRIEVAL/.test(e))).toBe(true);
    expect(r.warnings.some((w) => /AI provider/.test(w))).toBe(false);
  });

  it("never echoes a key value in error messages", () => {
    const r = validate({ ...validEnv, OPENAI_API_KEY: "test-value-must-not-appear" });
    expect(JSON.stringify(r)).not.toContain("test-value-must-not-appear");
  });
});

describe("T-2 both validators agree", () => {
  it.each(rejected)("same verdict for %s", (_label, patch) => {
    const env = { ...validEnv, ...patch };
    expect(validateTs(env).errors).toEqual((validateMjs as Validator)(env).errors);
  });
});
