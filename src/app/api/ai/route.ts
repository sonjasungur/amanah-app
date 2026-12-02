import { withProductionAiBlock } from "@/lib/ai/production-guard";
import { NextResponse } from "next/server";
import { getAmanahAIProvider } from "@/lib/ai/ai-provider";
import { getAiProviderName, isAiEnabled, requiresExternalAiConsent } from "@/lib/ai/config";
import { enforceAiSafety } from "@/lib/ai/safety";
import { checkRateLimit, logAiEvent } from "@/lib/ai/rate-limit";

async function handlePOST(request: Request) {
  try {
    if (!isAiEnabled()) {
      return NextResponse.json({ error: "KI deaktiviert" }, { status: 503 });
    }

    const ip = request.headers.get("x-forwarded-for") || "local";
    const rate = checkRateLimit(`chat:${ip}`);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Rate limit" }, { status: 429 });
    }

    const body = await request.json();
    const { messages, consentGranted } = body as {
      messages: { role: string; content: string }[];
      consentGranted?: boolean;
    };

    if (!messages?.length) {
      return NextResponse.json({ error: "Messages required" }, { status: 400 });
    }

    if (requiresExternalAiConsent() && consentGranted !== true) {
      return NextResponse.json({ error: "Consent required", requiresConsent: true }, { status: 403 });
    }

    const last = messages[messages.length - 1]?.content || "";
    const safety = enforceAiSafety(last, "knowledge");
    if (!safety.allowed) {
      logAiEvent("chat", getAmanahAIProvider().name, true);
      return NextResponse.json({ response: safety.redirectMessage, provider: getAiProviderName(), blocked: true });
    }

    // Never a free answer from a model: only what the released entries say.
    const provider = getAmanahAIProvider();
    const response = (await provider.knowledge(last)).answer;
    logAiEvent("chat", provider.name, true);
    return NextResponse.json({ response, provider: provider.name });
  } catch {
    logAiEvent("chat", getAiProviderName(), false, "chat error");
    return NextResponse.json({ error: "AI request failed" }, { status: 500 });
  }
}

// T-2: in production always 404, independent of any environment switch.
export const POST = withProductionAiBlock(handlePOST);
