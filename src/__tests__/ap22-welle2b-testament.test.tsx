/**
 * AP22 Welle 2 Teil B, Punkt 4: Kinderzahl direkt in der Testament-Vorbereitung (Owner 01.12.2026).
 */
import { describe, expect, it } from "vitest";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { migrateRawData } from "@/lib/domain/migration";
import type { AmanahOrdnerData, TestamentPreparation } from "@/lib/domain/types";
import { childCounts } from "@/lib/testament/children";
import { toFaraidInput } from "@/lib/testament/faraid-mapping";
import { PREPARATION_STEPS, isStepRelevant, writeCountValue } from "@/lib/testament/steps";

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
const withModel = (d: AmanahOrdnerData, m: Partial<TestamentPreparation["islamicModel"]>) => {
  d.testamentPreparation = { ...d.testamentPreparation, islamicModel: { ...d.testamentPreparation.islamicModel, ...m } };
  return d;
};
const relevant = (d: AmanahOrdnerData) => PREPARATION_STEPS.filter((s) => isStepRelevant(d.testamentPreparation, s)).map((s) => s.id);
const complete = { ownGender: "male", fatherAlive: "nein", motherAlive: "nein", grandparentsAlive: "nein", grandchildrenViaDeceasedSon: "nein", halfSiblings: "nein", adoptedChildren: "nein", otherRelatives: "nein", expectedChild: "nein", unclearParentage: "nein", missingRelative: "nein", otherSpecialCircumstances: "nein" } as const;

describe("Direct child count", () => {
  it("count questions appear only after 'ja'; 'other relatives' disappears with a son; minor children not after 'nein'", () => {
    const d = fresh();
    expect(relevant(d)).not.toContain("sonsCount");
    withModel(d, { hasChildren: "ja" });
    expect(relevant(d)).toEqual(expect.arrayContaining(["sonsCount", "daughtersCount", "otherRelatives", "minorChildren"]));
    withModel(d, { sonsCount: 2 });
    expect(relevant(d)).not.toContain("otherRelatives");
    withModel(d, { hasChildren: "nein" });
    expect(relevant(d)).not.toContain("minorChildren");
    expect(relevant(d)).not.toContain("sonsCount");
  });

  it("only whole numbers 0–30 are stored; empty means not answered", () => {
    const step = PREPARATION_STEPS.find((s) => s.id === "sonsCount")!;
    const prep = fresh().testamentPreparation;
    expect(writeCountValue(prep, step, "3").islamicModel.sonsCount).toBe(3);
    expect(writeCountValue(prep, step, "0").islamicModel.sonsCount).toBe(0);
    expect(writeCountValue(prep, step, "").islamicModel.sonsCount).toBeNull();
    expect(writeCountValue(prep, step, "2.5").islamicModel.sonsCount).toBeNull();
    const migrated = migrateRawData({ ...fresh(), testamentPreparation: { ...fresh().testamentPreparation, islamicModel: { ...fresh().testamentPreparation.islamicModel, sonsCount: "7", daughtersCount: 1 } } } as never);
    expect(migrated.testamentPreparation.islamicModel.sonsCount).toBeUndefined();
    expect(migrated.testamentPreparation.islamicModel.daughtersCount).toBe(1);
  });

  it("profile values are a suggestion; the preparation counts are used; differences are a contradiction", () => {
    const d = fresh();
    d.inheritanceProfile = { ...d.inheritanceProfile, sons: 1, daughters: 2 };
    withModel(d, { hasChildren: "ja" });
    expect(childCounts(d)).toMatchObject({ source: "profile", suggestion: { sons: 1, daughters: 2 }, contradictions: [] });
    withModel(d, { sonsCount: 1, daughtersCount: 2 });
    expect(childCounts(d)).toMatchObject({ source: "preparation", sons: 1, daughters: 2, contradictions: [] });
    withModel(d, { daughtersCount: 3 });
    expect(childCounts(d).contradictions[0]).toContain("Widerspruch: in der Vorbereitung 1 Söhne und 3 Töchter, im Erbprofil 1 Söhne und 2 Töchter");
    const r = toFaraidInput(withModel(d, complete));
    expect("missing" in r && r.missing.join(" ")).toContain("Widerspruch: in der Vorbereitung");
  });

  it("without a profile, the direct counts feed the (locked) model; the profile is never changed", () => {
    const d = withModel(fresh(), { ...complete, hasChildren: "ja", sonsCount: 2, daughtersCount: 1 });
    d.testamentPreparation.legalFacts = { ...d.testamentPreparation.legalFacts, maritalStatus: "ledig", differentReligionRelatives: "nein" };
    d.inheritanceProfile = { ...d.inheritanceProfile, siblings: false, stepchildren: false, fosterChildren: false };
    const r = toFaraidInput(d);
    expect("input" in r && r.input).toMatchObject({ sons: 2, daughters: 1 });
    expect(d.inheritanceProfile.sons).toBe(0);
  });

  it("children in contacts beyond the stated number are reported", () => {
    const d = withModel(fresh(), { hasChildren: "ja", sonsCount: 1, daughtersCount: 0 });
    d.familyMembers = [1, 2].map((n) => ({ id: `k${n}`, name: `Kind ${n}`, relation: "Kind", relationType: "kind" as const }));
    expect(childCounts(d).contradictions.join(" ")).toContain("sind 2 Kinder eingetragen, angegeben ist 1 Kind");
  });
});
