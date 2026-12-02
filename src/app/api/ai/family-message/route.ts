import { withProductionAiBlock } from "@/lib/ai/production-guard";
import { handleAiRoute } from "@/lib/ai/api-handler";
import { getAmanahAIProvider } from "@/lib/ai/ai-provider";
import type { FamilyMessageTone } from "@/lib/ai/types";

async function handlePOST(request: Request) {
  return handleAiRoute(request, "family-message", async (data, body) => {
    const tone = (body.tone as FamilyMessageTone) || "liebevoll";
    return getAmanahAIProvider().familyMessage(data, tone);
  });
}

// T-2: in production always 404, independent of any environment switch.
export const POST = withProductionAiBlock(handlePOST);
