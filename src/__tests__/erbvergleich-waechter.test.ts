import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard for the locked Erbvergleich (Owner-Vorgabe 01.12.2026, hardened after Fable NP2-2):
 * 1. Nothing outside src/lib/erbvergleich/** and src/__tests__/** imports the internal part or a single module file –
 *    in src/ (pages, components, export code, API routes, server actions) and in scripts/, e2e*, prisma/, deploy/ and
 *    root files. Static, dynamic (also with backticks), require, export-from and relative imports are resolved.
 * 2. Today no other function of the app depends on the module at all (ERLAUBTE_NUTZER is empty), so its release can
 *    never block the go-live. App code may not import test helpers (no detour via src/__tests__).
 * 3. The review-context key exists only in the module and the tests.
 * 4. Every module file with runtime code starts with `import "server-only";`; no allowed user is a client file.
 * 5. Next's server-only stub still throws for client bundles (a Next update would otherwise silently remove the guard).
 * Limit: imports built from string fragments at runtime (e.g. "erb" + "vergleich") cannot be resolved statically;
 * check 2 therefore also fails for ANY occurrence of the word "erbvergleich" outside the module and the tests.
 */
const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const MODUL = path.join(SRC, "lib", "erbvergleich");
const TESTS = path.join(SRC, "__tests__");
const ERLAUBTE_NUTZER: string[] = [];
const TOKEN = "amanah.erbvergleich.pruefkontext";

const AUSGESCHLOSSEN = new Set(["node_modules", ".next", ".next-e2e-flags", ".git", "generated", "docs", "public", "coverage", "playwright-report", "test-results"]);

function dateien(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (AUSGESCHLOSSEN.has(name)) return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return dateien(p);
    return /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(name) ? [p] : [];
  });
}

/** All files that are not part of the module or the tests: src/, scripts/, e2e*, prisma/, deploy/ and root files. */
function pruefDateien(): string[] {
  const wurzel = readdirSync(ROOT).filter((n) => !AUSGESCHLOSSEN.has(n));
  const istDir = (n: string) => statSync(path.join(ROOT, n)).isDirectory();
  const verzeichnisse = wurzel.filter((n) => istDir(n) && (["src", "scripts", "prisma", "deploy"].includes(n) || n.startsWith("e2e")));
  const wurzelDateien = wurzel.filter((n) => !istDir(n) && /\.(ts|js|mjs|cjs|mts)$/.test(n)).map((n) => path.join(ROOT, n));
  return [...verzeichnisse.flatMap((d) => dateien(path.join(ROOT, d))), ...wurzelDateien].filter((f) => !f.startsWith(MODUL + path.sep) && !f.startsWith(TESTS + path.sep));
}

/** Specifiers of static, dynamic (quotes or backticks), require and export-from imports. */
function importe(code: string): string[] {
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'`])([^"'`]+)\1/g)].map((m) => m[2]);
}

/** Resolves a specifier to an absolute path inside the project (alias "@/", relative, "src/…"); packages → null. */
function aufloesen(datei: string, spec: string): string | null {
  if (spec.startsWith("@/")) return path.join(SRC, spec.slice(2));
  if (spec.startsWith(".")) return path.resolve(path.dirname(datei), spec);
  if (spec.startsWith("src/")) return path.join(ROOT, spec);
  return null;
}

const imModul = (p: string) => p === MODUL || p.startsWith(MODUL + path.sep);
const OEFFENTLICH = [MODUL, "index", "index.ts", "types", "types.ts"].map((n, i) => (i === 0 ? n : path.join(MODUL, n)));
const istOeffentlicherEinstieg = (p: string) => OEFFENTLICH.includes(p);
const istTestordner = (p: string) => p === TESTS || p.startsWith(TESTS + path.sep);
const rel = (f: string) => path.relative(ROOT, f);
const verbotenerModulImport = (datei: string, spec: string) => {
  const ziel = aufloesen(datei, spec);
  return Boolean(ziel && imModul(ziel) && !istOeffentlicherEinstieg(ziel));
};

describe("Erbvergleich-Wächter", () => {
  const alle = pruefDateien();

  it("durchsucht auch scripts/, e2e* und Wurzeldateien", () => {
    expect(alle.some((f) => rel(f).startsWith("scripts" + path.sep))).toBe(true);
    expect(alle.some((f) => /^e2e/.test(rel(f)))).toBe(true);
    expect(alle.some((f) => rel(f) === "vitest.config.ts")).toBe(true);
  });

  it("kein Import des internen Teils oder einzelner Moduldateien außerhalb des Moduls und der Tests", () => {
    const verstoesse = alle.flatMap((f) => importe(readFileSync(f, "utf8")).filter((spec) => verbotenerModulImport(f, spec)).map((spec) => `${rel(f)} → ${spec}`));
    expect(verstoesse).toEqual([]);
  });

  it("keine Funktion der App hängt heute vom Erbvergleich ab – auch nicht über Wortvorkommen oder zusammengesetzte Pfade", () => {
    const nutzer = alle.filter((f) => /erbvergleich/i.test(readFileSync(f, "utf8"))).map(rel);
    expect(
      nutzer.filter((f) => !ERLAUBTE_NUTZER.includes(f)),
      "Diese Dateien erwähnen den gesperrten Erbvergleich. Bitte nicht den Test abschwächen: Vorhaben an Strang D bzw. die Koordination melden. " +
        "Freigabe nur nach Kanzlei- und Fachpersonenprüfung (R4 §1/§6) durch Eintrag der Datei in ERLAUBTE_NUTZER dieses Tests (nur Server-Dateien, nur Import von @/lib/erbvergleich); " +
        "bloße Erwähnungen (Texte, Kommentare) bis dahin umformulieren."
    ).toEqual([]);
  });

  it("kein App-Code importiert Testdateien oder Test-Helfer (kein Umweg über src/__tests__)", () => {
    const verstoesse = alle.flatMap((f) =>
      importe(readFileSync(f, "utf8"))
        .filter((spec) => {
          const ziel = aufloesen(f, spec);
          return Boolean(ziel && istTestordner(ziel)) || /(^|\/)__tests__(\/|$)/.test(spec);
        })
        .map((spec) => `${rel(f)} → ${spec}`)
    );
    expect(verstoesse).toEqual([]);
  });

  it("der Schlüssel des Prüfkontexts steht nur im Modul und in den Tests", () => {
    expect(alle.filter((f) => readFileSync(f, "utf8").includes(TOKEN)).map(rel)).toEqual([]);
  });

  it('jede Moduldatei mit Laufzeitcode beginnt mit import "server-only"', () => {
    const ohne = dateien(MODUL)
      .filter((f) => !f.endsWith(path.join("erbvergleich", "types.ts")))
      .filter((f) => {
        const ersteAnweisung = readFileSync(f, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .split("\n")
          .map((z) => z.trim())
          .find((z) => z && !z.startsWith("//"));
        return ersteAnweisung !== 'import "server-only";';
      })
      .map(rel);
    expect(ohne).toEqual([]);
  });

  it("kein erlaubter Nutzer ist eine Client-Datei", () => {
    for (const f of ERLAUBTE_NUTZER) expect(readFileSync(path.join(ROOT, f), "utf8")).not.toMatch(/^\s*["']use client["']/m);
  });

  it("Next' server-only-Stub wirft weiterhin im Client und ist im Server leer (Next-Update-Wächter)", () => {
    const dir = path.join(ROOT, "node_modules", "next", "dist", "compiled", "server-only");
    expect(readFileSync(path.join(dir, "index.js"), "utf8")).toMatch(/throw new Error\(/);
    expect(existsSync(path.join(dir, "empty.js"))).toBe(true);
  });

  it("der Wächter erkennt verbotene Schreibweisen (Selbsttest)", () => {
    const seite = path.join(SRC, "app", "x", "page.tsx");
    const verboten = (code: string, datei = seite) => importe(code).some((spec) => verbotenerModulImport(datei, spec));
    expect(verboten('import { x } from "@/lib/erbvergleich/intern";')).toBe(true);
    expect(verboten("const m = await import(`@/lib/erbvergleich/intern/vergleich`);")).toBe(true);
    expect(verboten("const m = require('@/lib/erbvergleich/intern/schalter');")).toBe(true);
    expect(verboten('export { vergleiche } from "@/lib/erbvergleich/intern/vergleich";')).toBe(true);
    expect(verboten('import { x } from "../erbvergleich/intern/deutsch";', path.join(SRC, "lib", "export", "a.ts"))).toBe(true);
    expect(verboten('import { erbvergleichFuerNutzer } from "@/lib/erbvergleich";')).toBe(false);
  });
});
