import { getDeploymentEnv } from "@/lib/deployment-env";

/**
 * T-2 (Owner 01.12.2026): no AI processing of customer data in production.
 * In the production deployment every server-side AI endpoint answers 404, whatever the environment
 * variables say. Staging (synthetic data only) and development keep their switches.
 */
export function isAiBlockedByDeployment(env: NodeJS.ProcessEnv = process.env): boolean {
  return getDeploymentEnv(env) === "production";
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

/** /api/ai and everything below it. */
export function isAiApiPath(pathname: string): boolean {
  return pathname === "/api/ai" || pathname.startsWith("/api/ai/");
}
