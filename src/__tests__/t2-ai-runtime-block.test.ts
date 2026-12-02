import { readdirSync, statSync } from "fs";
import { join, relative } from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { decideAiAtStart, enforceNoAiInProduction } from "@/lib/server/ai-production-gate";
import { getAiProviderName, getOpenAiApiKey, isAiEnabled } from "@/lib/ai/config";

// T-2 (Owner 01.12.2026) at runtime: the running app refuses / ignores AI in production,
// and every /api/ai route answers 404 in production whatever the switches say.

const AI_DIR = join(process.cwd(), "src/app/api/ai");
function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? routeFiles(p) : name === "route.ts" ? [p] : [];
  });
}
const ROUTES = routeFiles(AI_DIR).map((p) => relative(process.cwd(), p));
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

type Env = Record<string, string | undefined>;
const prodBase = { NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv;
const aiOn: Env = { AMANAH_AI_ENABLED: "true", AMANAH_AI_PROVIDER: "mock", NEXT_PUBLIC_AMANAH_AI_ENABLED: "true" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function stub(env: Env) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v ?? "");
}

describe("T-2 start gate", () => {
  it("refuses the start in production with server storage when AI is configured", () => {
    for (const patch of [aiOn, { OPENAI_API_KEY: "test-not-a-key" }, { AMANAH_EMBEDDING_PROVIDER: "openai" }]) {
      expect(decideAiAtStart({ ...prodBase, ...patch }, true).decision).toBe("refuse");
    }
  });

  it("only disables (no refusal) for a production build without server storage (local E2E)", () => {
    expect(decideAiAtStart({ ...prodBase, ...aiOn }, false).decision).toBe("disabled");
  });

  it("lets a clean production start, and leaves staging and development alone", () => {
    expect(decideAiAtStart({ ...prodBase, AMANAH_AI_PROVIDER: "rules", AMANAH_AI_ENABLED: "false" }, true).decision).toBe("ok");
    expect(decideAiAtStart({ ...prodBase, ...aiOn, AMANAH_DEPLOYMENT_ENV: "staging" }, true).decision).toBe("ok");
    expect(decideAiAtStart({ ...aiOn, NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv, true).decision).toBe("ok");
  });

  it("calls exit(1) on refusal and never logs a key value", () => {
    stub({ AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: "postgresql://x@localhost/x" });
    const logs: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((m: string) => void logs.push(m));
    const exit = vi.fn(() => {
      throw new Error("exit");
    }) as unknown as (code: number) => never;
    expect(() => enforceNoAiInProduction({ ...prodBase, OPENAI_API_KEY: "test-secret-value-xyz" }, exit)).toThrow("exit");
    expect(exit).toHaveBeenCalledWith(1);
    expect(logs.join("\n")).toContain("OPENAI_API_KEY");
    expect(logs.join("\n")).not.toContain("test-secret-value-xyz");
    spy.mockRestore();
  });
});

describe("T-2 AI switches read as off in production", () => {
  it("isAiEnabled/getAiProviderName/getOpenAiApiKey ignore the environment in production", () => {
    stub({ ...prodBase, ...aiOn, AMANAH_AI_PROVIDER: "openai", OPENAI_API_KEY: "test-not-a-key" });
    expect(isAiEnabled()).toBe(false);
    expect(getAiProviderName()).toBe("rules");
    expect(getOpenAiApiKey()).toBeUndefined();
  });

  it("staging keeps its switches", () => {
    stub({ ...prodBase, ...aiOn, AMANAH_DEPLOYMENT_ENV: "staging" });
    expect(isAiEnabled()).toBe(true);
  });
});

describe("T-2 every /api/ai route answers 404 in production", () => {
  it("finds the AI routes", () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(7);
  });

  it.each(ROUTES)("%s", async (file) => {
    stub({ ...prodBase, ...aiOn });
    const mod = (await import(/* @vite-ignore */ join(process.cwd(), file))) as Record<string, unknown>;
    const exported = METHODS.filter((m) => typeof mod[m] === "function");
    expect(exported.length).toBeGreaterThan(0);
    for (const m of exported) {
      const req = new Request("http://localhost/api/ai/x", {
        method: m,
        headers: { "content-type": "application/json" },
        body: m === "GET" ? undefined : JSON.stringify({ question: "Was ist eine Wasiyya?", freeText: "x", messages: [{ role: "user", content: "x" }] }),
      });
      const res = (await (mod[m] as (r: Request) => Promise<Response>)(req)) as Response;
      expect(res.status, `${file} ${m}`).toBe(404);
    }
  });

  it("outside production the status route still answers", async () => {
    stub({ ...aiOn, NODE_ENV: "test" });
    const mod = await import("@/app/api/ai/status/route");
    const res = await mod.GET();
    expect(res.status).toBe(200);
  });

  it("the proxy blocks /api/ai/** in production before any route, and only those paths", async () => {
    stub({ ...prodBase, ...aiOn });
    const { proxy } = await import("@/proxy");
    for (const path of ["/api/ai", "/api/ai/status", "/api/ai/extract", "/api/ai/future-route"]) {
      expect((await proxy(new NextRequest(`http://localhost${path}`))).status, path).toBe(404);
    }
    for (const path of ["/api/aid", "/api/knowledge/search", "/"]) {
      expect((await proxy(new NextRequest(`http://localhost${path}`))).status, path).not.toBe(404);
    }
  });
});

describe("T-2 a staging label cannot switch the block off for production data (Fable M4)", () => {
  const prodDb = "postgresql://amanah:x@postgres:5432/amanah?schema=public";
  it.each([
    ["AMANAH_DEPLOYMENT_ENV", { AMANAH_DEPLOYMENT_ENV: "staging", AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: prodDb }],
    ["NEXT_PUBLIC_AMANAH_ENVIRONMENT", { NEXT_PUBLIC_AMANAH_ENVIRONMENT: "staging", AMANAH_SERVER_STORAGE: "postgres", DATABASE_URL: prodDb }],
    ["production domain", { AMANAH_DEPLOYMENT_ENV: "staging", AMANAH_PUBLIC_BASE_URL: "https://wasiyya.de" }],
    ["www domain", { NEXT_PUBLIC_AMANAH_ENVIRONMENT: "staging", NEXT_PUBLIC_SITE_URL: "https://www.wasiyya.de/" }],
  ])("staging label + %s: start refused, switches off, routes 404", async (_l, patch) => {
    const env = { ...prodBase, ...aiOn, ...patch } as unknown as NodeJS.ProcessEnv;
    expect(decideAiAtStart(env, true).decision).toBe("refuse");
    stub(env as Env);
    expect(isAiEnabled()).toBe(false);
    const mod = await import("@/app/api/ai/status/route");
    expect((await mod.GET()).status).toBe(404);
  });

  it("real staging (own database and domain) keeps its switches", () => {
    const env = {
      ...prodBase,
      ...aiOn,
      AMANAH_DEPLOYMENT_ENV: "staging",
      AMANAH_SERVER_STORAGE: "postgres",
      DATABASE_URL: "postgresql://amanah_staging:x@postgres:5432/amanah_staging",
      AMANAH_PUBLIC_BASE_URL: "https://amanah-test.mscisystems.com",
    } as unknown as NodeJS.ProcessEnv;
    expect(decideAiAtStart(env, true).decision).toBe("ok");
  });
});
