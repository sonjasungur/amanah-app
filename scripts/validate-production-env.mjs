#!/usr/bin/env node
/**
 * Production env validation for deploy scripts (no TypeScript runtime required).
 * Keep in sync with src/lib/server/production-config.ts
 */

const PLACEHOLDER_PATTERNS = [
  /change-me/i,
  /replace_with/i,
  /example\.com/i,
  /your[_-]?secret/i,
  /dev-only/i,
  /local-only/i,
  /in-production/i,
  /amanah_dev_password/i,
];

/**
 * T-2 (Owner 01.12.2026): keine KI-Verarbeitung von Kundendaten in Produktion.
 * Jede aktivierte KI-Konfiguration ist ein Fehler, keine Warnung.
 * Erlaubt sind nur: Provider leer, "none", "disabled", "off" oder "rules"
 * (lokale, deterministische Regeln ohne KI und ohne externe Uebertragung).
 */
export const ALLOWED_PRODUCTION_AI_PROVIDERS = ["", "none", "disabled", "off", "rules"];
const AI_FLAG_NAMES = ["AMANAH_AI_ENABLED", "AI_ENABLED", "NEXT_PUBLIC_AMANAH_AI_ENABLED"];
const AI_PROVIDER_NAMES = ["AMANAH_AI_PROVIDER", "AI_PROVIDER"];
const AI_KEY_NAME_PATTERN =
  /^(OPENAI|AZURE_OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE_AI|GOOGLE_GENERATIVE_AI|MISTRAL|COHERE|GROQ|HUGGINGFACE|HF|TOGETHER|PERPLEXITY|DEEPSEEK|XAI|AMANAH_AI|AI)_(API_)?(KEY|TOKEN|SECRET)$/;

export function collectProductionAiErrors(env) {
  const errors = [];
  for (const name of AI_PROVIDER_NAMES) {
    const value = (env[name] ?? "").trim().toLowerCase();
    if (!ALLOWED_PRODUCTION_AI_PROVIDERS.includes(value)) {
      errors.push(`${name}=${value} is not allowed in production (no AI processing of customer data; use rules or none)`);
    }
  }
  for (const name of AI_FLAG_NAMES) {
    const value = (env[name] ?? "").trim().toLowerCase();
    if (value && value !== "false" && value !== "0" && value !== "off" && value !== "no") {
      errors.push(`${name} must be false in production (no AI processing of customer data)`);
    }
  }
  const embedding = (env.AMANAH_EMBEDDING_PROVIDER ?? "").trim().toLowerCase();
  if (embedding && embedding !== "none" && embedding !== "disabled" && embedding !== "off") {
    errors.push("AMANAH_EMBEDDING_PROVIDER must be none in production (no AI processing of customer data)");
  }
  const retrieval = (env.AMANAH_KNOWLEDGE_RETRIEVAL ?? "").trim().toLowerCase();
  if (retrieval && retrieval !== "keyword") {
    errors.push("AMANAH_KNOWLEDGE_RETRIEVAL must be keyword in production (embedding/hybrid send questions to an AI service)");
  }
  for (const name of Object.keys(env).sort()) {
    if (AI_KEY_NAME_PATTERN.test(name) && (env[name] ?? "").trim()) {
      errors.push(`${name} must not be set in production (no AI processing of customer data)`);
    }
  }
  return errors;
}

export function isPlaceholderValue(value) {
  if (!value || !String(value).trim()) return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(String(value).trim()));
}

/**
 * Owner decision F9 (deletion ledger in production). false: missing ledger is a warning; true: an error. Flip only with
 * the owner's decision; the runtime refuses a start without ledger on a database that already carries an anchor anyway.
 */
export const LEDGER_MANDATORY_IN_PRODUCTION = false;

export function validateProductionEnv(env = process.env) {
  const errors = [];
  const warnings = [];

  if (env.NODE_ENV !== "production") {
    warnings.push("NODE_ENV is not production");
  }

  if (!env.DATABASE_URL?.trim()) {
    errors.push("DATABASE_URL is required");
  } else if (isPlaceholderValue(env.DATABASE_URL)) {
    errors.push("DATABASE_URL still contains a placeholder value");
  }

  const sessionSecret = env.SESSION_SECRET?.trim() || env.AUTH_SECRET?.trim();
  if (!sessionSecret) {
    errors.push("SESSION_SECRET (or AUTH_SECRET) is required");
  } else if (sessionSecret.length < 32) {
    errors.push("SESSION_SECRET must be at least 32 characters");
  } else if (isPlaceholderValue(sessionSecret)) {
    errors.push("SESSION_SECRET still contains a placeholder value");
  }

  // Data encryption at rest (see src/lib/server/data-encryption.ts)
  const dataKeys = env.AMANAH_DATA_KEYS?.trim();
  if (!dataKeys) {
    errors.push("AMANAH_DATA_KEYS is required in production (data encryption at rest)");
  } else {
    const entries = dataKeys.split(",").map((e) => e.trim().split(":"));
    if (entries.some(([kid, b64]) => !kid || !b64 || Buffer.from(b64, "base64").length !== 32)) {
      errors.push("AMANAH_DATA_KEYS must be kid:base64 entries with 32-byte keys");
    }
    const active = env.AMANAH_DATA_KEY_ACTIVE?.trim();
    if (active && !entries.some(([kid]) => kid === active)) {
      errors.push("AMANAH_DATA_KEY_ACTIVE is not in AMANAH_DATA_KEYS");
    }
  }
  if (env.AMANAH_DATA_ENCRYPTION === "optional") {
    errors.push("AMANAH_DATA_ENCRYPTION=optional is not allowed in production");
  }

  if (env.POSTGRES_PASSWORD && isPlaceholderValue(env.POSTGRES_PASSWORD)) {
    errors.push("POSTGRES_PASSWORD still contains a placeholder value");
  }

  if (env.AMANAH_BILLING_MODE === "sandbox") {
    errors.push("AMANAH_BILLING_MODE=sandbox is not allowed in production (no live payments are implemented)");
  }
  if (env.AMANAH_BILLING_MODE === "stripe_test") {
    errors.push("AMANAH_BILLING_MODE=stripe_test is not allowed in production (Stripe test mode is for staging only)");
  }
  // Live keys are refused everywhere until a live mode is implemented and approved (docs 25).
  for (const name of ["AMANAH_STRIPE_SECRET_KEY", "AMANAH_STRIPE_PUBLISHABLE_KEY"]) {
    if (/^(sk|rk|pk)_live_/.test(env[name]?.trim() ?? "")) {
      errors.push(`${name} is a Stripe live key — only test mode is implemented`);
    }
  }
  // Fable 6-M2: nothing can be bought in production, so nothing may be locked behind a package.
  if (env.AMANAH_BILLING_ENFORCE === "true") {
    errors.push("AMANAH_BILLING_ENFORCE=true is not allowed in production (no purchase is possible)");
  }
  if (env.AMANAH_BILLING_ENFORCE === "true" && !env.AMANAH_PLUS_LAUNCH_AT?.trim()) {
    errors.push("AMANAH_BILLING_ENFORCE=true needs AMANAH_PLUS_LAUNCH_AT so existing accounts keep their features");
  }
  if (env.AMANAH_MAIL_TRANSPORT === "brevo" || env.AMANAH_MAIL_TRANSPORT === "postmark") {
    if (!env.AMANAH_MAIL_API_KEY?.trim() || isPlaceholderValue(env.AMANAH_MAIL_API_KEY)) {
      errors.push("AMANAH_MAIL_API_KEY is required for the configured mail provider");
    }
    if (!env.AMANAH_MAIL_FROM?.trim() || isPlaceholderValue(env.AMANAH_MAIL_FROM)) {
      errors.push("AMANAH_MAIL_FROM is required for the configured mail provider");
    }
  }
  if (env.AMANAH_MAIL_TRANSPORT === "smtp") {
    if (!env.AMANAH_SMTP_USER?.trim() || isPlaceholderValue(env.AMANAH_SMTP_USER)) {
      errors.push("AMANAH_SMTP_USER is required for AMANAH_MAIL_TRANSPORT=smtp");
    }
    if (!env.AMANAH_SMTP_PASSWORD?.trim() || isPlaceholderValue(env.AMANAH_SMTP_PASSWORD)) {
      errors.push("AMANAH_SMTP_PASSWORD is required for AMANAH_MAIL_TRANSPORT=smtp");
    }
    if (!env.AMANAH_MAIL_FROM?.trim() || isPlaceholderValue(env.AMANAH_MAIL_FROM)) {
      errors.push("AMANAH_MAIL_FROM is required for AMANAH_MAIL_TRANSPORT=smtp");
    }
  }
  if (env.AMANAH_MAIL_ALLOWLIST?.trim()) {
    errors.push("AMANAH_MAIL_ALLOWLIST must not be set in production (staging test only)");
  }
  if (env.AMANAH_MAIL_TRANSPORT === "outbox") {
    errors.push("AMANAH_MAIL_TRANSPORT=outbox is for development only");
  }
  if (env.AMANAH_INTERNAL_TOOLS === "true") {
    errors.push("AMANAH_INTERNAL_TOOLS must not be enabled in production");
  }
  if (env.AMANAH_KNOWLEDGE_PREVIEW === "true") {
    errors.push("AMANAH_KNOWLEDGE_PREVIEW must not be enabled in production (unpublished drafts)");
  }
  if (env.AMANAH_DEV_OUTBOX === "true") {
    errors.push("AMANAH_DEV_OUTBOX must not be enabled in production");
  }
  if (env.AMANAH_STAGING_DIRECT_LOGIN?.trim()) {
    errors.push("AMANAH_STAGING_DIRECT_LOGIN must not be set in production (staging acceptance only)");
  }
  if (!env.AMANAH_PUBLIC_BASE_URL?.trim() && !env.NEXT_PUBLIC_SITE_URL?.trim() && !env.NEXT_PUBLIC_APP_URL?.trim()) {
    errors.push("AMANAH_PUBLIC_BASE_URL (or NEXT_PUBLIC_SITE_URL) is required for links in e-mails");
  }
  if (env.AMANAH_DELETION_LEDGER !== "required") {
    // Fable NP2-H1 / owner F9: becomes an error by setting LEDGER_MANDATORY_IN_PRODUCTION = true (one-line commit
    // with the owner decision). Until then a warning.
    (LEDGER_MANDATORY_IN_PRODUCTION ? errors : warnings).push(
      "Deletion ledger off: a restored backup brings deleted accounts back (owner decision F9)"
    );
  } else if (!env.AMANAH_DELETION_LEDGER_WATERMARK?.trim()) {
    warnings.push("Deletion ledger without AMANAH_DELETION_LEDGER_WATERMARK: no protection if ledger and head are restored together");
  }
  if ((env.AMANAH_MAIL_TRANSPORT ?? "disabled") === "disabled") {
    warnings.push("No mail transport configured: registration, e-mail confirmation and password reset are unavailable");
  }
  if (env.AMANAH_SEARCH_INDEXING === "true") {
    warnings.push("AMANAH_SEARCH_INDEXING=true: public pages are open to search engines (only after the public-start release)");
  }

  if (env.NEXT_PUBLIC_AUTH_MODE !== "api") {
    errors.push("NEXT_PUBLIC_AUTH_MODE must be api in production");
  }

  if (env.NEXT_PUBLIC_STORAGE_MODE !== "api") {
    errors.push("NEXT_PUBLIC_STORAGE_MODE must be api in production");
  }

  if (env.AMANAH_SERVER_STORAGE !== "postgres") {
    errors.push("AMANAH_SERVER_STORAGE must be postgres in production");
  }

  errors.push(...collectProductionAiErrors(env));
  // Fable M4: a staging label in production would switch off staging-only checks and the runtime AI block.
  if (env.AMANAH_DEPLOYMENT_ENV?.trim() === "staging") {
    errors.push("AMANAH_DEPLOYMENT_ENV=staging is not allowed in production");
  }
  if (env.NEXT_PUBLIC_AMANAH_ENVIRONMENT?.trim() === "staging") {
    errors.push("NEXT_PUBLIC_AMANAH_ENVIRONMENT=staging is not allowed in production");
  }

  if (!env.NEXT_PUBLIC_SITE_URL?.trim() && !env.NEXT_PUBLIC_APP_URL?.trim()) {
    warnings.push("NEXT_PUBLIC_SITE_URL or NEXT_PUBLIC_APP_URL should be set");
  } else if (isPlaceholderValue(env.NEXT_PUBLIC_SITE_URL || env.NEXT_PUBLIC_APP_URL)) {
    warnings.push("Public site URL still uses example.com placeholder");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function sanitizeEnvForLogs(env = process.env) {
  const keys = [
    "NODE_ENV",
    "NEXT_PUBLIC_AUTH_MODE",
    "NEXT_PUBLIC_STORAGE_MODE",
    "AMANAH_SERVER_STORAGE",
    "AMANAH_AI_PROVIDER",
    "AMANAH_AI_ENABLED",
    "AMANAH_KNOWLEDGE_RETRIEVAL",
    "AMANAH_BILLING_MODE",
    "AMANAH_MAIL_TRANSPORT",
  ];
  const out = {};
  for (const key of keys) {
    if (env[key] !== undefined) out[key] = String(env[key]);
  }
  if (env.DATABASE_URL) out.DATABASE_URL = "[set]";
  if (env.SESSION_SECRET) out.SESSION_SECRET = "[set]";
  if (env.AMANAH_DATA_KEYS) out.AMANAH_DATA_KEYS = "[set]";
  if (env.OPENAI_API_KEY) out.OPENAI_API_KEY = "[set]";
  if (env.AMANAH_SMTP_PASSWORD) out.AMANAH_SMTP_PASSWORD = "[set]";
  if (env.AMANAH_STRIPE_SECRET_KEY) out.AMANAH_STRIPE_SECRET_KEY = "[set]";
  if (env.AMANAH_STRIPE_WEBHOOK_SECRET) out.AMANAH_STRIPE_WEBHOOK_SECRET = "[set]";
  return out;
}

if (process.argv[1]?.endsWith("validate-production-env.mjs")) {
  const result = validateProductionEnv(process.env);
  for (const w of result.warnings) console.log("⚠", w);
  for (const e of result.errors) console.error("✗", e);
  console.log("Env summary:", JSON.stringify(sanitizeEnvForLogs(process.env)));
  process.exit(result.valid ? 0 : 1);
}
