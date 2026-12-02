/**
 * AP22 EA-04.3: every internal link on the public topic pages and the home page points to an existing
 * route (or public file), and none points to a page that is switched off in production. Links are
 * collected from the pages and everything they import (header, footer, sections, link data).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve("src");
const PUBLIC = resolve("public");
const PAGES = ["", "konvertierte", "janazah-kompass", "barzakh", "patientenverfuegung", "testament-erbe", "akuter-todesfall", "islam-oder-kultur", "bestatter", "sadaqa-jariya"];
/** Routes that answer 404 in production (preview or internal switches). Public pages must not link there. */
const SWITCHED_OFF = ["/partner", "/wissen/zentrum", "/wissen/redaktion", "/intern", "/brand-review", "/kasse/sandbox"];

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  return [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find(existsSync) ?? null;
}

function reachable(entries: string[]): string[] {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)) {
      const next = resolveImport(file, m[1]);
      if (next) queue.push(next);
    }
  }
  return [...seen];
}

/** Route patterns from src/app (page files); [param] matches one segment. */
function routes(): RegExp[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n === "page.tsx" ? [dir] : []));
  return walk(join(SRC, "app")).map((dir) => {
    const path = "/" + relative(join(SRC, "app"), dir).split("/").filter((s) => s && !/^\(.*\)$/.test(s)).join("/");
    return new RegExp(`^${path.replace(/\[[^\]]+\]/g, "[^/]+")}/?$`);
  });
}

function linksOf(files: string[]): Map<string, string[]> {
  const links = new Map<string, string[]>();
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    const patterns = [/href\s*=\s*\{?\s*["'`](\/[^"'`\s]*)["'`]/g, /\b(?:href|path|link|to|url)\s*:\s*["'`](\/[^"'`\s]*)["'`]/g, /\b(?:push|replace)\(\s*["'`](\/[^"'`\s]*)["'`]/g];
    for (const re of patterns) {
      for (const m of code.matchAll(re)) {
        if (m[1].includes("${") || m[1].startsWith("/api/")) continue;
        const target = m[1].replace(/[?#].*$/, "") || "/";
        links.set(target, [...(links.get(target) ?? []), relative(SRC, file)]);
      }
    }
  }
  return links;
}

describe("EA-04.3: links on the public pages", () => {
  const entries = [join(SRC, "app/layout.tsx"), ...PAGES.map((p) => join(SRC, "app", p, "page.tsx"))];
  const links = linksOf(reachable(entries));
  const known = routes();

  it("finds the pages and a reasonable number of links", () => {
    for (const e of entries) expect(existsSync(e), e).toBe(true);
    expect(links.size).toBeGreaterThan(20);
  });

  it("every internal link points to an existing route or public file", () => {
    const broken = [...links].filter(([target]) => !known.some((r) => r.test(target)) && !existsSync(join(PUBLIC, target)));
    expect(broken.map(([t, from]) => `${t} (in ${[...new Set(from)].join(", ")})`)).toEqual([]);
  });

  it("no public page links to a page that is switched off in production", () => {
    const gated = [...links.keys()].filter((t) => SWITCHED_OFF.some((g) => t === g || t.startsWith(`${g}/`)));
    expect(gated).toEqual([]);
  });
});
