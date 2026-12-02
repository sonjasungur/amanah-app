/**
 * Quellenprüfung v3 (aussagen.csv `korrektur_v3`, KORREKTURLISTE-NACHTRAG-FABLE1.md, -KQ4.md,
 * WIDERSPRUECHE.md) for the files of Strang B. v3 replaces earlier wordings; ENTFERNEN = not shipped.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { ruleBasedAIProvider } from "@/lib/ai/rule-based-ai-provider";
import { translations } from "@/lib/i18n/translations";
import { PREPARATION_STEPS } from "@/lib/testament/steps";
import { PRAYER_WISH_LABELS } from "@/lib/vorsorge/janazah-wishes";
import { GHUSL_PRESENCE_LABELS } from "@/lib/vorsorge/ghusl-kafan-wishes";
import * as rules from "@/lib/vorsorge/rule-texts";

const read = (p: string) => readFileSync(p, "utf8");

describe("Quellenprüfung v3, Strang B", () => {
  it("M9: no page promises an expert review that does not take place", () => {
    for (const p of ["barzakh", "sadaqa-jariya", "janazah-kompass", "islam-oder-kultur", "testament-erbe"]) {
      const text = read(`src/app/${p}/page.tsx`);
      expect(text, p).not.toContain("fachlicher Prüfung.");
      expect(text, p).toMatch(/redaktionelle(r|n) (Quellen)?[Pp]rüfung/);
    }
    expect(read("src/app/patientenverfuegung/page.tsx")).toContain("veröffentlicht erst nach redaktioneller Prüfung; medizinische und rechtliche Inhalte zusätzlich nach fachlicher Prüfung.");
    expect(read("src/app/dashboard/ghusl-kafan/page.tsx")).toContain("nach der redaktionellen Quellenprüfung als Information, jeweils mit Quelle.");
    const de = translations.de as Record<string, string>;
    const en = translations.en as Record<string, string>;
    expect(de["janazah.section.ghuslKafan.desc"]).toBe("Du wählst, wo es Spielraum gibt. Feste Regeln erscheinen nach der redaktionellen Quellenprüfung als Information, jeweils mit Quelle.");
    expect(en["janazah.section.ghuslKafan.desc"]).toContain("with sources, after editorial source review");
  });

  it("rule texts carry the v3 wordings; presenceSpouse is removed and the option is neutral", () => {
    const text = (id: string) => [...Object.values(rules.RULE_SETS).flat(), ...Object.values(rules.OPTION_NOTES)].find((r) => r.id === `form:rule-texts:${id}`)?.text;
    expect(text("GHUSL_RULES.1")).toContain("seiner verstorbenen Tochter an (Ṣaḥīḥ al-Buḫārī 1253)");
    // Fable N31: the single sentence of WIDERSPRUECHE W01.
    expect(text("KAFAN_RULES.1")).toBe("Nach Ibn Qudāma (al-Muġnī 2/388, ḥanbalitisch) werden Leichentuch und die notwendigen Kosten von Vorbereitung und Beisetzung aus dem Nachlass vor Schulden, Vermächtnis und Erbe bezahlt.");
    expect(text("PRAYER_RULES.1")).toContain("‚Betet über euren Gefährten‘ (Ṣaḥīḥ al-Buḫārī 2289)");
    expect(text("PRAYER_RULES.3")).toContain("so ist es ein Übel, das ihr von euren Nacken ablegt");
    expect(text("WOMEN_RULES.1")?.startsWith("Als Saʿd ibn Abī Waqqāṣ starb")).toBe(true);
    expect(text("WOMEN_RULES.2")).toContain("(Ṣaḥīḥ Muslim 974b)");
    expect(text("WOMEN_RULES.2")).not.toContain("beim Besuch der Gräber");
    expect(text("OPTION_NOTES.presenceSpouse")).toBeUndefined();
    expect(GHUSL_PRESENCE_LABELS.spouse).toContain("soweit das Waschteam zustimmt");
    expect(JSON.stringify(rules)).not.toMatch(/nach meiner Schule zulässig|möglich nach allen Schulen|fest vorgesehen/);
  });

  it("form labels, help texts and steps", () => {
    expect(PRAYER_WISH_LABELS.absentee_abroad).toContain("wenn die Gemeinde es durchführt");
    expect(PRAYER_WISH_LABELS.absentee_abroad).not.toContain("Rechtsschule");
    // help-topics.ts (form:help-topics:definitionen) is reworked by Strang C (fast/c 6ee66ea, Fable 1-M2):
    // the religious terms there only point to the knowledge centre. Strang B leaves the file unchanged.
    const help = (id: string) => PREPARATION_STEPS.find((s) => s.id === id)?.help ?? "";
    // Integration RC1 (Owner 02.12.2026): the statements with their sources are in the inheritance register (locked until
    // the release of religion), not in the client bundle; the v3 wording is kept there unchanged.
    expect(help("religion")).not.toContain("6764");
    const register = JSON.parse(read("src/lib/release/erbrecht-inhalte.json")).inhalte as { id: string; text: string; fachgebiete: string[] }[];
    const text = (id: string) => register.find((x) => x.id === id);
    expect(text("schritt.religion.quelle")?.text).toContain("Ṣaḥīḥ al-Buḫārī 6764");
    expect(text("schritt.religion.quelle")?.fachgebiete).toEqual(["religion"]);
    expect(text("schritt.gender")?.text).toContain("(Qurʾān 4:12)");
  });

  it("letter drafts do not phrase religious valuations; placeholders instead", async () => {
    for (const tone of ["liebevoll", "sachlich", "kurz", "ausfuehrlich"] as const) {
      const { message } = await ruleBasedAIProvider.familyMessage(structuredClone(defaultAmanahData), tone);
      expect(message, tone).not.toMatch(/kulturellen Trauerfeiern|islamische Grundsätze|zeitnahe Beisetzung|würdevolle islamische Bestattung/);
    }
  });
});
