import { withProductionAiBlock } from "@/lib/ai/production-guard";
import { handleAiRoute } from "@/lib/ai/api-handler";
import { getAmanahAIProvider } from "@/lib/ai/ai-provider";

async function handlePOST(request: Request) {
  return handleAiRoute(request, "completion-review", async (data) => {
    return getAmanahAIProvider().completionReview(data);
  });
}

// T-2: in production always 404, independent of any environment switch.
export const POST = withProductionAiBlock(handlePOST);
