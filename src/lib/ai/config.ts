import type { AiProviderName } from "./types";
import { isAiBlockedByDeployment } from "./production-guard";

/** T-2: always false in the production deployment, whatever the switches say. */
export function isAiEnabled(): boolean {
  if (isAiBlockedByDeployment()) return false;
  const v = process.env.AMANAH_AI_ENABLED ?? process.env.AI_ENABLED;
  return v === "true" || v === "1";
}

/** Client-visible AI UI. Independent of server flag; both default off. */
export function isAiUiEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_AMANAH_AI_ENABLED;
  return v === "true" || v === "1";
}

export function getAiProviderName(): AiProviderName {
  // T-2: never an external or simulated AI provider in the production deployment.
  if (isAiBlockedByDeployment()) return "rules";
  const name = (process.env.AMANAH_AI_PROVIDER || process.env.AI_PROVIDER || "rules").toLowerCase();
  if (name === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (name === "mock") return "mock";
  if (name === "openai") return "rules";
  return "rules";
}

export function requiresExternalAiConsent(): boolean {
  return getAiProviderName() === "openai";
}

export function getAiModelFast(): string {
  return process.env.AMANAH_AI_MODEL_FAST || process.env.OPENAI_MODEL || "gpt-4o-mini";
}

export function getAiModelSmart(): string {
  return process.env.AMANAH_AI_MODEL_SMART || process.env.OPENAI_MODEL || "gpt-4o-mini";
}

export function getOpenAiApiKey(): string | undefined {
  if (isAiBlockedByDeployment()) return undefined;
  return process.env.OPENAI_API_KEY || undefined;
}

export const AI_CONSENT_STORAGE_KEY = "amanah-ai-consent";

export type AiConsentStatus = "granted" | "denied" | "pending";

export function isExternalProviderActive(): boolean {
  return getAiProviderName() === "openai";
}
