#!/usr/bin/env node
/**
 * Staging env validation: every production rule, except that the dev outbox (AMANAH_DEV_OUTBOX)
 * and sandbox / Stripe test billing are allowed — plus rules that keep staging synthetic and closed:
 * real mail only to the owner's allowlisted addresses (AMANAH_MAIL_ALLOWLIST, owner 23.11.2026),
 * registration only for reserved test domains (plus those addresses), a database of its own,
 * no external AI. See docs/strategy/22-staging-und-pilot.md.
 *
 *   set -a; source .env.staging; set +a; node scripts/validate-staging-env.mjs
 */
import { sanitizeEnvForLogs, validateProductionEnv } from "./validate-production-env.mjs";

/** RFC 2606 / RFC 6761: never resolvable, so no real mailbox can be registered. */
const RESERVED_TLDS = [".invalid", ".test", ".example"];

const ALLOWED_IN_STAGING = [
  "AMANAH_MAIL_TRANSPORT=outbox",
  "AMANAH_MAIL_ALLOWLIST must not",
  "AMANAH_BILLING_MODE=sandbox",
  "AMANAH_BILLING_MODE=stripe_test",
  "AMANAH_DEV_OUTBOX must not",
  "AMANAH_INTERNAL_TOOLS must not",
  // Article review on password-protected staging (owner orders 22.11., 26.11. and 05.12.2026).
  "AMANAH_KNOWLEDGE_PREVIEW must not",
  "AMANAH_STAGING_DIRECT_LOGIN must not",
  "AMANAH_DEPLOYMENT_ENV=staging is not allowed",
  "NEXT_PUBLIC_AMANAH_ENVIRONMENT=staging is not allowed",
];
// Fable M4: staging must never point at production data (same markers as src/lib/ai/production-guard.ts).
const PRODUCTION_DATABASE_NAME = "amanah";
const PRODUCTION_HOSTS = ["wasiyya.de", "www.wasiyya.de"];
function hostOf(url) {
  try {
    return url ? new URL(url).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

function databaseName(url) {
  try {
    return new URL(url).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
}

export function validateStagingEnv(env = process.env) {
  const base = validateProductionEnv(env);
  const errors = base.errors.filter((e) => !ALLOWED_IN_STAGING.some((allowed) => e.includes(allowed)));
  const warnings = [...base.warnings];

  if (env.AMANAH_DEPLOYMENT_ENV !== "staging") errors.push("AMANAH_DEPLOYMENT_ENV must be staging");
  if (databaseName(env.DATABASE_URL ?? "") === PRODUCTION_DATABASE_NAME) {
    errors.push("Staging must not use the production database name");
  }
  if ([env.AMANAH_PUBLIC_BASE_URL, env.NEXT_PUBLIC_SITE_URL, env.NEXT_PUBLIC_APP_URL].some((u) => PRODUCTION_HOSTS.includes(hostOf(u)))) {
    errors.push("Staging must not use the production domain");
  }
  if (env.NEXT_PUBLIC_AMANAH_ENVIRONMENT !== "staging") {
    errors.push("NEXT_PUBLIC_AMANAH_ENVIRONMENT must be staging (banner, noindex)");
  }
  // One-tap login (owner 24.11.2026): only a reserved .invalid test address, never a real account.
  const direct = env.AMANAH_STAGING_DIRECT_LOGIN?.trim();
  if (direct && !/^[a-z0-9._+-]+@[a-z0-9.-]+\.invalid$/i.test(direct)) {
    errors.push("AMANAH_STAGING_DIRECT_LOGIN must be a single address on a .invalid test domain");
  }

  const mail = env.AMANAH_MAIL_TRANSPORT ?? "disabled";
  const allowlist = (env.AMANAH_MAIL_ALLOWLIST ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  if (mail === "smtp") {
    if (allowlist.length === 0) {
      errors.push("Staging may send real mail only to AMANAH_MAIL_ALLOWLIST (owner addresses); set it or use outbox");
    }
    if (allowlist.length > 5 || !allowlist.every((a) => /^[^@\s,]+@[^@\s,]+\.[a-z]{2,}$/i.test(a))) {
      errors.push("AMANAH_MAIL_ALLOWLIST must list at most 5 exact addresses");
    }
    if (env.AMANAH_DEV_OUTBOX !== "true") {
      errors.push("AMANAH_DEV_OUTBOX=true is required with the allowlist, so test accounts keep their outbox");
    }
  } else if (mail !== "outbox" && mail !== "disabled") {
    errors.push("Staging must not use a mail provider other than the owner's SMTP with an allowlist");
  }

  const domains = (env.AMANAH_REGISTRATION_ALLOWED_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (domains.length === 0) {
    errors.push("AMANAH_REGISTRATION_ALLOWED_DOMAINS is required on staging (reserved test domains only)");
  } else if (!domains.every((d) => RESERVED_TLDS.some((tld) => d.endsWith(tld)))) {
    errors.push(`AMANAH_REGISTRATION_ALLOWED_DOMAINS may only contain reserved domains (${RESERVED_TLDS.join(", ")})`);
  }

  if (!/staging/i.test(databaseName(env.DATABASE_URL ?? ""))) {
    errors.push("DATABASE_URL must point to a separate staging database (name contains 'staging')");
  }
  if (env.AMANAH_INTERNAL_TOOLS === "true") {
    errors.push("AMANAH_INTERNAL_TOOLS must stay off on staging (editorial and review pages); use AMANAH_DEV_OUTBOX for test accounts");
  }
  if (env.AMANAH_AI_ENABLED === "true" || env.NEXT_PUBLIC_AMANAH_AI_ENABLED === "true") {
    errors.push("External AI must stay off on staging");
  }
  if (env.AMANAH_BILLING_ENFORCE === "true") {
    errors.push("AMANAH_BILLING_ENFORCE must stay off until the owner approves the Plus split");
  }
  if ((env.AMANAH_BILLING_MODE === "sandbox" || env.AMANAH_BILLING_MODE === "stripe_test") && env.AMANAH_BILLING_TEST_APPROVED !== "true") {
    warnings.push("AMANAH_BILLING_MODE is a test mode, but AMANAH_BILLING_TEST_APPROVED is not true: the server keeps payments disabled");
  }
  if (env.AMANAH_BILLING_MODE === "sandbox" && (env.AMANAH_SANDBOX_WEBHOOK_SECRET?.trim().length ?? 0) < 32) {
    errors.push("AMANAH_SANDBOX_WEBHOOK_SECRET (32+ chars) is required for sandbox billing");
  }
  if (env.AMANAH_BILLING_MODE === "stripe_test") {
    if (!/^(sk|rk)_test_[A-Za-z0-9]{10,}$/.test(env.AMANAH_STRIPE_SECRET_KEY?.trim() ?? "")) {
      errors.push("AMANAH_STRIPE_SECRET_KEY must be a Stripe test key (sk_test_… or rk_test_…) of the Amanah account");
    }
    if (!/^whsec_[A-Za-z0-9]{10,}$/.test(env.AMANAH_STRIPE_WEBHOOK_SECRET?.trim() ?? "")) {
      errors.push("AMANAH_STRIPE_WEBHOOK_SECRET (whsec_…) of the staging webhook endpoint is required");
    }
    warnings.push("Stripe: use the test keys of the separate Amanah account, never keys of another business (docs 25)");
  }
  if (env.AMANAH_KNOWLEDGE_PREVIEW === "true") {
    warnings.push("AMANAH_KNOWLEDGE_PREVIEW=true: unpublished drafts are readable, keep staging behind its password");
  }
  warnings.push("Use data keys, session secret and database credentials that differ from production");

  return { valid: errors.length === 0, errors, warnings };
}

if (process.argv[1]?.endsWith("validate-staging-env.mjs")) {
  const result = validateStagingEnv(process.env);
  for (const w of result.warnings) console.log("⚠", w);
  for (const e of result.errors) console.error("✗", e);
  console.log("Env summary:", JSON.stringify(sanitizeEnvForLogs(process.env)));
  process.exit(result.valid ? 0 : 1);
}
