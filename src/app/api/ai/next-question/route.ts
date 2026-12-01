import { withProductionAiBlock } from "@/lib/ai/production-guard";
import { handleAiRoute } from "@/lib/ai/api-handler";
import { getAmanahAIProvider } from "@/lib/ai/ai-provider";

async function handlePOST(request: Request) {
  return handleAiRoute(request, "next-question", async (data) => {
    const result = await getAmanahAIProvider().nextQuestion(data);
    return result;
  });
}

// T-2: in production always 404, independent of any environment switch.
export const POST = withProductionAiBlock(handlePOST);
