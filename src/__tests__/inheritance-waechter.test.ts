import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Hard lock of the farāʾiḍ calculator in the bundle (Fable Strang C, finding A1):
 * 1. Every runtime file of src/lib/inheritance starts with `import "server-only";` (types.ts has no runtime code).
 * 2. No client file ("use client") reaches src/lib/inheritance through a runtime import – directly or through any
 *    chain of imports inside src/. Type-only imports (`import type …`) are erased and allowed.
 * 3. The same holds for the Erbvergleich module (src/lib/erbvergleich), which builds on the calculator, and for the
 *    register of unreviewed inheritance texts and the subject-area release (src/lib/release/erbrecht-*, release list).
 * Next.js additionally refuses a client import of a "server-only" file at build time.
 */
const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "src");
const GESPERRT = [
  path.join(SRC, "lib", "inheritance"),
  path.join(SRC, "lib", "erbvergleich"),
  // Owner 02.12.2026: unreviewed inheritance texts and the release list leave the server only through erbrecht-freigabe.ts.
  path.join(SRC, "lib", "release", "erbrecht-freigabe.ts"),
  path.join(SRC, "lib", "release", "erbrecht-inhalte.json"),
  path.join(SRC, "lib", "release", "release-list.ts"),
  path.join(SRC, "lib", "release", "islamische-inhalte.json"),
  // AB-5: the traffic light rules and the shared gate of the locked server interfaces.
  path.join(SRC, "lib", "release", "erbrecht-ampel.ts"),
  path.join(SRC, "lib", "server", "gesperrte-anfrage.ts"),
  // RC-M3: release gate of the B contents and their server-only sources.
  path.join(SRC, "lib", "release", "b-inhalte.ts"),
  path.join(SRC, "lib", "vorsorge", "rule-texts.ts"),
  path.join(SRC, "lib", "vorsorge", "digital-letter-templates.ts"),
  path.join(SRC, "lib", "burial", "checklist-data.ts"),
];
const rel = (f: string) => path.relative(ROOT, f);

function dateien(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "generated" || name === "__tests__") return [];
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return dateien(p);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [p] : [];
  });
}

/** Runtime import specifiers; `import type` and `export type` are skipped. */
function laufzeitImporte(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/^\s*(import|export)\s+(type\s+)?([^;]*?)\s+from\s+(["'`])([^"'`]+)\4/gm)) {
    if (m[2]) continue;
    // `import { type A, type B } from` is erased as well
    if (/^\{\s*(type\s+[\w$]+\s*(as\s+[\w$]+)?\s*,?\s*)+\}$/.test(m[3].trim())) continue;
    out.push(m[5]);
  }
  for (const m of code.matchAll(/^\s*import\s+(["'`])([^"'`]+)\1/gm)) out.push(m[2]);
  for (const m of code.matchAll(/\b(?:import|require)\s*\(\s*(["'`])([^"'`]+)\1/g)) out.push(m[2]);
  return out;
}

function aufloesen(von: string, spec: string): string | null {
  let basis: string;
  if (spec.startsWith("@/")) basis = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) basis = path.resolve(path.dirname(von), spec);
  else return null;
  for (const k of [basis, `${basis}.ts`, `${basis}.json`, `${basis}.tsx`, path.join(basis, "index.ts"), path.join(basis, "index.tsx")]) {
    if (existsSync(k) && statSync(k).isFile()) return k;
  }
  return null;
}

const gesperrt = (f: string) => GESPERRT.some((g) => f === g || f.startsWith(g + path.sep));
const istClient = (code: string) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(code);

describe("Farāʾiḍ-Rechner: harte Sperre im Client-Bundle", () => {
  const alle = dateien(SRC);

  it("jede Laufzeitdatei von src/lib/inheritance beginnt mit import \"server-only\"", () => {
    const ohne = dateien(path.join(SRC, "lib", "inheritance"))
      .filter((f) => !f.endsWith("types.ts"))
      .filter((f) => !readFileSync(f, "utf8").startsWith('import "server-only";'))
      .map(rel);
    expect(ohne).toEqual([]);
  });

  it("keine Client-Datei erreicht inheritance, erbvergleich oder das Erbrecht-Register über eine Laufzeit-Importkette", () => {
    const cache = new Map<string, string[]>();
    const kanten = (f: string) => {
      if (!cache.has(f)) cache.set(f, laufzeitImporte(readFileSync(f, "utf8")).map((s) => aufloesen(f, s)).filter((x): x is string => Boolean(x)));
      return cache.get(f)!;
    };
    const verstoesse: string[] = [];
    for (const start of alle.filter((f) => istClient(readFileSync(f, "utf8")))) {
      const gesehen = new Set<string>([start]);
      const weg = new Map<string, string>();
      const warteschlange = [start];
      while (warteschlange.length) {
        const f = warteschlange.shift()!;
        for (const z of kanten(f)) {
          if (gesehen.has(z)) continue;
          gesehen.add(z);
          weg.set(z, f);
          if (gesperrt(z)) {
            const kette = [z];
            let k = f;
            while (k) { kette.unshift(k); k = weg.get(k)!; }
            verstoesse.push(kette.map(rel).join(" → "));
            continue;
          }
          warteschlange.push(z);
        }
      }
    }
    expect(verstoesse, "Client-Datei importiert den gesperrten Erbrechner (nur serverseitig erlaubt, Fable C A1)").toEqual([]);
  });

  it("die Testament-Vorbereitung ist ein Server-Teil plus Client-Teil ohne Rechner", () => {
    const seite = readFileSync(path.join(SRC, "app", "dashboard", "testament", "vorbereitung", "page.tsx"), "utf8");
    const client = readFileSync(path.join(SRC, "app", "dashboard", "testament", "vorbereitung", "vorbereitung-client.tsx"), "utf8");
    expect(istClient(seite)).toBe(false);
    expect(istClient(client)).toBe(true);
    expect(laufzeitImporte(client).filter((x) => /lib\/(inheritance|release\/erbrecht-freigabe)/.test(x))).toEqual([]);
    expect(client).not.toMatch(/calculateFaraid|FaraidModelResult/);
  });

  it("der Wächter erkennt Laufzeit- und überspringt Typimporte (Selbsttest)", () => {
    expect(laufzeitImporte('import { calculateFaraid } from "@/lib/inheritance";')).toEqual(["@/lib/inheritance"]);
    expect(laufzeitImporte('import type { RuleSet } from "@/lib/inheritance";')).toEqual([]);
    expect(laufzeitImporte('import { type RuleSet } from "@/lib/inheritance";')).toEqual([]);
    expect(laufzeitImporte("const m = await import(`@/lib/inheritance/calculate`);")).toEqual(["@/lib/inheritance/calculate"]);
    expect(istClient('"use client";\nimport x from "y";')).toBe(true);
    expect(laufzeitImporte('import daten from "./erbrecht-inhalte.json";')).toEqual(["./erbrecht-inhalte.json"]);
    expect(gesperrt(path.join(SRC, "lib", "release", "erbrecht-inhalte.json"))).toBe(true);
  });
});
