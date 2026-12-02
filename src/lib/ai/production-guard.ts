import { getDeploymentEnv } from "@/lib/deployment-env";

/**
 * T-2 (Owner 01.12.2026): no AI processing of customer data in production.
 * In the production deployment every server-side AI endpoint answers 404, whatever the environment
 * variables say. Staging (synthetic data only) and development keep their switches.
 */
/** Production data markers (Fable M4): the production database name and the public production hosts. */
export const PRODUCTION_DATABASE_NAME = "amanah";
export const PRODUCTION_HOSTS = ["wasiyya.de", "www.wasiyya.de"];

function databaseName(url: string | undefined): string {
  try {
    return url ? decodeURIComponent(new URL(url).pathname.replace(/^\//, "")) : "";
  } catch {
    return "";
  }
}

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

/** True when the configuration points at production data, whatever the deployment label says. */
export function looksLikeProductionData(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.AMANAH_SERVER_STORAGE === "postgres" && databaseName(env.DATABASE_URL) === PRODUCTION_DATABASE_NAME) return true;
  return [env.AMANAH_PUBLIC_BASE_URL, env.NEXT_PUBLIC_SITE_URL, env.NEXT_PUBLIC_APP_URL].some((u) => PRODUCTION_HOSTS.includes(hostOf(u)));
}

/**
 * Production deployment, or a production build (NODE_ENV=production) that carries a staging label but points at
 * the production database or domain: a staging label must never switch the block off for production data.
 */
export function isAiBlockedByDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  if (getDeploymentEnv(env) === "production") return true;
  return env.NODE_ENV === "production" && looksLikeProductionData(env);
}

export function aiNotAvailableResponse(): Response {
  return Response.json({ error: "Nicht gefunden." }, { status: 404, headers: { "Cache-Control": "no-store" } });
}

/** Wraps a route handler: in production the handler is never called. */
export function withProductionAiBlock<A extends unknown[]>(
  handler: (...args: A) => Promise<Response> | Response,
): (...args: A) => Promise<Response> {
  return async (...args: A) => (isAiBlockedByDeployment() ? aiNotAvailableResponse() : handler(...args));
}

/** Production at runtime (same rule): also used to switch off test payments and the Plus lock in production. */
export function isProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return isAiBlockedByDeployment(env);
}

/** /api/ai and everything below it. */
export function isAiApiPath(pathname: string): boolean {
  return pathname === "/api/ai" || pathname.startsWith("/api/ai/");
}
