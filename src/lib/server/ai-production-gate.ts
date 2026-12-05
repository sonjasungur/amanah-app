import { isAiBlockedByDeployment } from "@/lib/ai/production-guard";
import { isPostgresStorage } from "./config";
import { collectProductionAiErrors } from "./production-config";

export type AiStartDecision = "ok" | "refuse" | "disabled";

/**
 * T-2 (Owner 01.12.2026), checked at server start before any request is answered.
 * - Production deployment with server storage (real customer data): an enabled AI configuration
 *   refuses the start.
 * - Production build without server storage (local E2E runs of the production build, no customer
 *   data on the server): the start goes ahead, but the AI configuration is ignored — every /api/ai
 *   route answers 404 and the AI switches read as off — and this is logged loudly. Refusing there
 *   would break the local E2E runs, which inherit the developer shell's variables.
 * - Staging and development: unchanged (staging is checked by validate-staging-env.mjs).
 * Logs variable names only, never values of keys.
 */
export function decideAiAtStart(env: NodeJS.ProcessEnv = process.env, postgres: boolean = isPostgresStorage()): {
  decision: AiStartDecision;
  errors: string[];
} {
  if (!isAiBlockedByDeployment(env)) return { decision: "ok", errors: [] };
  const errors = collectProductionAiErrors(env);
  if (errors.length === 0) return { decision: "ok", errors };
  return { decision: postgres ? "refuse" : "disabled", errors };
}

export function enforceNoAiInProduction(env: NodeJS.ProcessEnv = process.env, exit: (code: number) => never = process.exit): AiStartDecision {
  const { decision, errors } = decideAiAtStart(env);
  if (decision === "refuse") {
    for (const e of errors) console.error(`[ai] ${e}`);
    console.error("[ai] start refused: AI configuration enabled in production (T-2)");
    exit(1);
  }
  if (decision === "disabled") {
    for (const e of errors) console.error(`[ai] ${e}`);
    console.error("[ai] AI CONFIGURATION IGNORED: production build without server storage — all /api/ai routes answer 404 (T-2)");
  }
  return decision;
}
