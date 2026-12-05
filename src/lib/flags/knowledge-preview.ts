import { getDeploymentEnv } from "@/lib/deployment-env";

/**
 * P2.7: the knowledge centre (entry page, six rubrics, full articles) is a preview of unpublished drafts.
 * It is reachable without signing in, but only where this switch is on: in local development or with
 * AMANAH_KNOWLEDGE_PREVIEW=true at runtime. Production must never set it (refused by the deploy check), so there every page answers 404.
 * Staging passes it through (default off) and may switch it on only behind its password, by owner decision.
 * Publishing needs an explicit owner decision and its own change.
 */
/**
 * Staging addresses whose name does not say "staging". Matched exactly (owner order 05.12.2026: article review on
 * staging); any other host, subdomain or look-alike stays a production marker.
 */
const STAGING_HOSTS: readonly string[] = ["amanah-test.mscisystems.com"];

/**
 * Fable Nachprüfung R3: production markers beside the deployment flag. A production build (NODE_ENV=production) counts
 * as production when its database or its public address is not a staging one, even if AMANAH_DEPLOYMENT_ENV says
 * "staging" (staging uses the database amanah_staging and a staging.*, localhost or listed staging address).
 */
export function hasProductionMarkers(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  const db = env.DATABASE_URL?.trim();
  if (db && !/staging/i.test(db)) return true;
  for (const url of [env.NEXT_PUBLIC_SITE_URL, env.NEXT_PUBLIC_APP_URL]) {
    const u = url?.trim();
    if (!u) continue;
    let host = "";
    try {
      host = new URL(u).hostname;
    } catch {
      return true;
    }
    if (!STAGING_HOSTS.includes(host) && !/staging|localhost|127\.0\.0\.1/i.test(host)) return true;
  }
  return false;
}

export function isKnowledgePreviewEnabled(): boolean {
  // Fable Strang C M4/R3: never in production, whatever the variable says (checked at runtime, not only at deploy).
  if (getDeploymentEnv() === "production" || hasProductionMarkers()) return false;
  return process.env.NODE_ENV === "development" || process.env.AMANAH_KNOWLEDGE_PREVIEW === "true";
}

/**
 * Editorial review pages (/wissen/redaktion: every draft with its review status). Open with the internal tools or,
 * on password-protected staging, with the knowledge preview, so the owner can review all articles (owner order
 * 26.11.2026). The deploy check (scripts/validate-production-env.mjs, run by deploy-preflight.sh; mirrored in
 * src/lib/server/production-config.ts) refuses both switches for production, and docker-compose.prod.yml does not
 * pass them through. In production the knowledge preview is also off in the program (Fable N23); the internal
 * tools switch is refused by the deploy check.
 */
export function isEditorialPreviewEnabled(): boolean {
  if (getDeploymentEnv() === "production" || hasProductionMarkers()) return false;
  return isKnowledgePreviewEnabled() || process.env.AMANAH_INTERNAL_TOOLS === "true";
}
