import { vi } from "vitest";
import { clearUnreviewedCache } from "@/lib/vorsorge/unreviewed";

/**
 * Test helper: answers the browser's fetch calls for unreviewed content the way the server would, with the preview
 * switch on or off. Since RC-M3 (Owner 02.12.2026) a text goes out only with the preview switch AND its release:
 * "freigegeben" simulates the owner release of all B contents (default: with the preview switch); with
 * freigegeben=false the real (locked) release lists apply and the routes answer {preview:false}.
 */
export async function serveUnreviewed(preview: boolean, freigegeben: boolean = preview) {
  clearUnreviewedCache();
  vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", preview ? "true" : "false");
  const routen = {
    rules: await import("@/app/api/vorsorge/regeln/route"),
    checklist: await import("@/app/api/bestattung/checkliste/route"),
    letters: await import("@/app/api/digitaler-nachlass/vorlagen/route"),
  };
  const b = await import("@/lib/release/b-inhalte");
  const { parseChecklistTarget } = await import("@/lib/burial/checklists");
  const { bFreigabe } = await import("./helpers/b-freigabe");
  const f = bFreigabe(preview);
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (!freigegeben) {
      if (url.pathname === "/api/vorsorge/regeln") return routen.rules.GET();
      if (url.pathname === "/api/bestattung/checkliste") return routen.checklist.GET(new Request(url));
      if (url.pathname === "/api/digitaler-nachlass/vorlagen") return routen.letters.GET();
      return new Response("{}", { status: 404 });
    }
    if (url.pathname === "/api/vorsorge/regeln") return Response.json(b.regelnAntwort(f));
    if (url.pathname === "/api/digitaler-nachlass/vorlagen") return Response.json(b.vorlagenAntwort(f));
    if (url.pathname === "/api/bestattung/checkliste") {
      if (!preview) return Response.json({ preview: false });
      const target = parseChecklistTarget(url.searchParams);
      return target ? Response.json(b.checklisteAntwort(target, f)) : Response.json({ error: "Unbekanntes Ziel" }, { status: 400 });
    }
    return new Response("{}", { status: 404 });
  });
}
