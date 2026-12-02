import { vi } from "vitest";
import { clearUnreviewedCache } from "@/lib/vorsorge/unreviewed";

/**
 * Test helper: answers the browser's fetch calls for unreviewed content with the real route handlers,
 * with the preview switch on or off. So component tests see exactly what the server would send.
 */
export async function serveUnreviewed(preview: boolean) {
  clearUnreviewedCache();
  vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", preview ? "true" : "false");
  const rules = await import("@/app/api/vorsorge/regeln/route");
  const checklist = await import("@/app/api/bestattung/checkliste/route");
  const letters = await import("@/app/api/digitaler-nachlass/vorlagen/route");
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/api/vorsorge/regeln") return rules.GET();
    if (url.pathname === "/api/bestattung/checkliste") return checklist.GET(new Request(url));
    if (url.pathname === "/api/digitaler-nachlass/vorlagen") return letters.GET();
    return new Response("{}", { status: 404 });
  });
}
