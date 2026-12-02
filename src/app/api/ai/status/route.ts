import { withProductionAiBlock } from "@/lib/ai/production-guard";
import { NextResponse } from "next/server";
import { getAiProviderName, isAiEnabled, requiresExternalAiConsent } from "@/lib/ai/config";

async function handleGET() {
  return NextResponse.json({
    enabled: isAiEnabled(),
    provider: getAiProviderName(),
    requiresExternalConsent: requiresExternalAiConsent(),
    disclaimer: "Orientierung — keine Rechts-, Medizin- oder Fatwa-Beratung.",
  });
}

// T-2: in production always 404, independent of any environment switch.
export const GET = withProductionAiBlock(handleGET);
