import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard for the locked Erbvergleich (Owner-Vorgabe 01.12.2026):
 * 1. Nothing outside src/lib/erbvergleich/** and the tests imports the internal part (src/lib/erbvergleich/intern) or a
 *    single file of the module – app pages, components, export code, API routes, server actions included.
 * 2. Today no other function of the app depends on the module at all, so its release can never block the go-live.
 *    When the UI is connected after both reviews, add the importing file to ERLAUBTE_NUTZER (public entry only).
 * 3. Every file of the module is marked "server-only".
 */
const SRC = path.resolve(__dirname, "..");
const MODUL = path.join(SRC, "lib", "erbvergleich");
const ERLAUBTE_NUTZER: string[] = [];

function dateien(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name === "generated" ? [] : dateien(p);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [p] : [];
  });
}

const importe = (code: string) => [...code.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["']([^"']+)["']/g)].map((m) => m[1]);

describe("Erbvergleich-Wächter", () => {
  const alle = dateien(SRC).filter((f) => !f.startsWith(MODUL + path.sep) && !f.startsWith(path.join(SRC, "__tests__") + path.sep));

  it("kein Import des internen Teils oder einzelner Moduldateien außerhalb des Moduls und der Tests", () => {
    const verstoesse = alle.flatMap((f) =>
      importe(readFileSync(f, "utf8"))
        .filter((spec) => /(^|\/)lib\/erbvergleich\/(?!index$|types$)/.test(spec) || /(^|\/)erbvergleich\/intern(\/|$)/.test(spec))
        .map((spec) => `${path.relative(SRC, f)} → ${spec}`)
    );
    expect(verstoesse).toEqual([]);
  });

  it("keine Funktion der App hängt heute vom Erbvergleich ab (auch nicht vom öffentlichen Einstieg)", () => {
    const nutzer = alle.filter((f) => importe(readFileSync(f, "utf8")).some((spec) => /(^|\/)lib\/erbvergleich(\/|$)/.test(spec))).map((f) => path.relative(SRC, f));
    expect(nutzer.filter((f) => !ERLAUBTE_NUTZER.includes(f))).toEqual([]);
  });

  it("jede Datei des Moduls mit Laufzeitcode ist als server-only markiert", () => {
    const ohne = dateien(MODUL)
      .filter((f) => !f.endsWith(path.join("erbvergleich", "types.ts")))
      .filter((f) => !readFileSync(f, "utf8").includes('import "server-only";'))
      .map((f) => path.relative(SRC, f));
    expect(ohne).toEqual([]);
  });

  it("der Wächter erkennt einen verbotenen Import (Selbsttest)", () => {
    expect(importe('import { x } from "@/lib/erbvergleich/intern";').some((s) => /erbvergleich\/intern/.test(s))).toBe(true);
    expect(importe('const m = await import("@/lib/erbvergleich/intern/vergleich");').some((s) => /erbvergleich\/intern/.test(s))).toBe(true);
  });
});
