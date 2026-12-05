/**
 * AP22 Welle 2 Teil B, Punkt 2: Bestattung und Überführung (EA-13.1, EA-13.3, D-22).
 * Guided decision with first wish and alternative, contradictions shown, checklists only per
 * federal state or destination country, old answers kept.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { serveUnreviewed } from "./unreviewed-fetch";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { migrateRawData, normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { BUNDESLAENDER, CHECKLIST_STATUS, REPATRIATION_COUNTRIES } from "@/lib/burial/checklists";
import { CHECKLIST_ENTRIES, CHECKLIST_FILE_STATUS, checklistFor } from "@/lib/burial/checklist-data";
import {
  NOT_CARRIED_OUT,
  burialChecklists,
  burialConflicts,
  burialDecision,
  burialRows,
  deriveBurialDecision,
  legacyBurialEntries,
  normalizeBurialDecision,
} from "@/lib/vorsorge/burial-decision";
import { buildJanazah } from "@/lib/documents/model";
import { buildPackage } from "@/lib/vorsorge/emergency-package";
import { buildFamilyLetterTemplate } from "@/lib/export/family-letter-template";
import { getArea, getAreaState } from "@/lib/vorsorge/areas";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/bestattung", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function withAnswers(j: Partial<AmanahOrdnerData["janazahWishes"]>, b: Partial<AmanahOrdnerData["burialPreference"]> = {}): AmanahOrdnerData {
  const d = fresh();
  d.janazahWishes = { ...d.janazahWishes, ...j };
  d.burialPreference = { ...d.burialPreference, ...b };
  return d;
}

describe("EA-13.1 decision derived from the old answers (D-22)", () => {
  it("repatriation yes → repatriation; Germany yes → Germany; unsure → open; nothing → empty", () => {
    expect(deriveBurialDecision(withAnswers({ repatriation: "yes" })).first.kind).toBe("repatriation");
    expect(deriveBurialDecision(withAnswers({}, { repatriationPreferred: true })).first.kind).toBe("repatriation");
    expect(deriveBurialDecision(withAnswers({ burialGermany: true, repatriation: "no" })).first.kind).toBe("germany");
    expect(deriveBurialDecision(withAnswers({}, { burialGermanyPreferred: true })).first.kind).toBe("germany");
    expect(deriveBurialDecision(withAnswers({ repatriation: "unsure" })).first.kind).toBe("open");
    expect(deriveBurialDecision(fresh()).first.kind).toBe("");
  });

  it("contradictory yes answers → open and 'bitte prüfen', never resolved silently", () => {
    const d = withAnswers({ burialGermany: true }, { repatriationPreferred: true });
    expect(burialDecision(d).first.kind).toBe("open");
    expect(burialConflicts(d)).toHaveLength(1);
    expect(burialRows(d).some(([l, v]) => l === "Bitte prüfen" && v!.includes("sowohl"))).toBe(true);
    // Once the person decides, the old conflict is no longer reported, the old answers stay.
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "germany" }, firstConfirmed: true };
    expect(burialConflicts(d)).toEqual([]);
    expect(legacyBurialEntries(d).map((e) => e.key)).toEqual(["burialGermany", "repatriationPreferred"]);
  });

  it("muslim grave field is taken over; the family-grave free text is not interpreted (Fable N5)", () => {
    const d = deriveBurialDecision(withAnswers({ muslimGraveyard: true, familyGrave: "Nein, keins" }));
    expect(d).toMatchObject({ muslimGraveyard: "wanted", familyGraveStatus: "" });
  });

  it("migration keeps every old answer and text; normalisation is repeatable and drops wrong values", () => {
    const before = withAnswers(
      { burialGermany: true, repatriation: "unsure", burialCountryNotes: "Lieber hier", repatriationNotes: "Zur Not Bosnien", documentNotes: "Pass im Ordner", muslimGraveyard: true },
      { burialGermanyPreferred: true, decisionCriteria: "Kinder leben hier", cityPlz: "70173 Stuttgart", contactPerson: "Yusuf", costDocumentNotes: "Vorsorgevertrag", familyNote: "Bitte einig bleiben" },
    );
    const once = migrateRawData(JSON.parse(JSON.stringify(before)));
    expect(normalizeData(JSON.parse(JSON.stringify(once)))).toEqual(once);
    expect(once.burialPreference).toEqual(before.burialPreference);
    expect(once.janazahWishes.burial).toBeUndefined();
    expect(legacyBurialEntries(once).map((e) => e.value)).toEqual([
      "Ja", "Unsicher", "Ja", "Lieber hier", "Zur Not Bosnien", "Pass im Ordner", "Ja", "Kinder leben hier", "70173 Stuttgart", "Yusuf", "Vorsorgevertrag", "Bitte einig bleiben",
    ]);
    const n = normalizeBurialDecision({ first: { kind: "repatriation", country: "TR", countryOther: "x" }, alternative: { kind: "none" }, bundesland: "XX", transport: "boot", criteria: ["costs", "?"], notes: 5 })!;
    expect(n).toMatchObject({ first: { kind: "repatriation", country: "TR" }, alternative: { kind: "none" }, bundesland: "", transport: "", criteria: ["costs"], notes: "" });
    expect(n.first.countryOther).toBeUndefined();
  });
});

describe("EA-13.2/13.3 checklists – never universal", () => {
  it("the data is the unreviewed research draft with all required fields", () => {
    expect(CHECKLIST_STATUS).toContain("UNGEPRÜFT");
    expect(CHECKLIST_FILE_STATUS).toBe(CHECKLIST_STATUS);
    expect(CHECKLIST_ENTRIES.length).toBe(69);
    for (const e of CHECKLIST_ENTRIES) {
      for (const k of ["dokument", "behoerde", "bezugsquelle", "verantwortlich", "hinweis", "quelle_link", "stand"] as const) expect(e[k], `${e.id}.${k}`).toBeTruthy();
      expect(e.verifiziert).toBe(false);
      expect(e.quelle_link).toMatch(/^https:\/\//);
      if (e.gilt_fuer === "deutschland") expect(e.bundesland!.every((b) => b in BUNDESLAENDER)).toBe(true);
      else expect(e.zielland!.every((c) => c in REPATRIATION_COUNTRIES)).toBe(true);
    }
  });

  it("no selection → no list; Germany needs a federal state; other country → ask the consulate", () => {
    expect(checklistFor({ kind: "germany", bundesland: "" }).entries).toEqual([]);
    expect(checklistFor({ kind: "repatriation", country: "", transport: "", bundesland: "" }).entries).toEqual([]);
    expect(checklistFor({ kind: "repatriation", country: "other", transport: "luft", bundesland: "BW" }).missing[0]).toContain("Konsulat");
    const bw = checklistFor({ kind: "germany", bundesland: "BW" }).entries;
    expect(bw.length).toBeGreaterThan(5);
    expect(bw.every((e) => e.gilt_fuer === "deutschland" && e.bundesland!.includes("BW"))).toBe(true);
    expect(bw.map((e) => e.id)).toContain("de-bw-tuch");
    expect(bw.map((e) => e.id)).not.toContain("de-by-tuch");
  });

  it("repatriation: by country and transport; the burial permit depends on the federal state", () => {
    const tr = checklistFor({ kind: "repatriation", country: "TR", transport: "luft", bundesland: "BY" });
    expect(tr.entries.every((e) => e.gilt_fuer === "ueberfuehrung" && e.zielland!.includes("TR"))).toBe(true);
    expect(tr.entries.map((e) => e.id)).toContain("ue-leichenpass-by");
    expect(tr.entries.map((e) => e.id)).not.toContain("ue-leichenpass-hb");
    expect(tr.missing).toEqual([]);
    const noState = checklistFor({ kind: "repatriation", country: "TR", transport: "", bundesland: "" });
    expect(noState.entries.some((e) => e.id.startsWith("ue-leichenpass"))).toBe(false);
    expect(noState.missing).toHaveLength(2);
    const ma = checklistFor({ kind: "repatriation", country: "MA", transport: "luft", bundesland: "BY" }).entries.map((e) => e.id);
    expect(ma).not.toEqual(tr.entries.map((e) => e.id));
  });
});

describe("Outputs", () => {
  it("Janazah document, emergency package and family letter read the decision; checklist printed per target, unreviewed", () => {
    const d = withAnswers({ repatriationNotes: "Zur Not Bosnien", preferredCemetery: "Friedhof Izmir" });
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "repatriation", country: "TR" }, alternative: { kind: "germany" }, bundesland: "BW", transport: "luft" };
    // The checklists are printed only when the server sent them (preview); here the server module stands in.
    expect(JSON.stringify(buildJanazah(d))).not.toContain("Unterlagen – ");
    const doc = JSON.stringify(buildJanazah(d, { burialChecklist: checklistFor }));
    expect(doc).toContain("Überführung nach Türkei");
    expect(doc).toContain("In Deutschland");
    expect(doc).toContain("Unterlagen – Erster Wunsch: Überführung nach Türkei");
    expect(doc).toContain("Unterlagen – Alternative: In Deutschland");
    expect(doc).toContain("ungeprüft");
    expect(doc).toContain("Zur Not Bosnien");
    expect(doc).toContain("Friedhof Izmir");
    expect(burialChecklists(d, checklistFor)).toHaveLength(2);
    const pkg = JSON.stringify(buildPackage(d, new Set(["janazah"]), new Set()));
    expect(pkg).toContain("Überführung nach Türkei");
    expect(buildFamilyLetterTemplate(d)).toContain("Erster Wunsch: Überführung nach Türkei; Alternative: In Deutschland");
    expect(getAreaState(d, getArea("janazah")).missing).not.toContain("Ort der Beisetzung");
  });
});

describe("Page Bestattung", () => {
  it("guided choice, contradiction shown, checklists appear only after a selection, old answers kept", async () => {
    const d = withAnswers({ burialGermany: true, burialCountryNotes: "Lieber hier" }, { repatriationPreferred: true });
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(true);
    const { default: Page } = await import("@/app/dashboard/bestattung/page");
    render(<Page />);
    expect(screen.getByTestId("burial-not-carried-out").textContent).toBe(NOT_CARRIED_OUT);
    expect(screen.getByTestId("burial-conflict").textContent).toContain("sowohl");
    expect(screen.getByTestId("burial-checklist-none")).toBeTruthy();

    act(() => {
      fireEvent.click(screen.getByTestId("burial-first-repatriation"));
    });
    act(() => {
      fireEvent.change(screen.getByTestId("burial-first-country"), { target: { value: "TR" } });
    });
    expect(screen.queryByTestId("burial-conflict")).toBeNull();
    expect(screen.getByTestId("burial-repatriation-note")).toBeTruthy();
    // Without a federal state, the burial permit cannot be named yet.
    expect(screen.getAllByTestId("burial-checklist-missing").length).toBeGreaterThan(0);
    act(() => {
      fireEvent.change(screen.getByTestId("burial-bundesland"), { target: { value: "BW" } });
    });
    act(() => {
      fireEvent.change(screen.getByTestId("burial-transport"), { target: { value: "luft" } });
    });
    act(() => {
      fireEvent.click(screen.getByTestId("burial-alternative-germany"));
    });
    const lists = screen.getAllByTestId("burial-checklist");
    expect(lists).toHaveLength(2);
    await within(lists[0]).findAllByTestId("burial-checklist-entry");
    await within(lists[1]).findAllByTestId("burial-checklist-entry");
    expect(within(lists[0]).getAllByTestId("burial-checklist-entry").length).toBeGreaterThan(3);
    expect(within(lists[0]).getAllByTestId("burial-checklist-unverified").every((n) => n.textContent!.startsWith("freigegeben"))).toBe(true); // RC-N6
    expect(within(lists[1]).getAllByTestId("burial-checklist-entry").length).toBeGreaterThan(3);

    const saved = useAmanahStore.getState().janazahWishes;
    expect(saved.burial).toMatchObject({ first: { kind: "repatriation", country: "TR" }, alternative: { kind: "germany" }, bundesland: "BW", transport: "luft" });
    expect(saved.burialGermany).toBe(true);
    expect(useAmanahStore.getState().burialPreference.repatriationPreferred).toBe(true);
    expect(screen.getByTestId("burial-legacy").textContent).toContain("Lieber hier");

    act(() => {
      fireEvent.click(screen.getByTestId("burial-legacy-burialPreference.repatriationPreferred").querySelector("button")!);
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Löschen" }));
    });
    expect(useAmanahStore.getState().burialPreference.repatriationPreferred).toBeNull();
  });
});

describe("Owner rule: no unreviewed legal content in production", () => {
  it("route: no list without the preview switch or without the release (RC-M3); released, only the requested target; unknown targets refused", async () => {
    const { GET } = await import("@/app/api/bestattung/checkliste/route");
    await serveUnreviewed(false);
    expect(await (await GET(new Request("http://x/api/bestattung/checkliste?kind=germany&bundesland=BW"))).json()).toEqual({ preview: false });
    await serveUnreviewed(true);
    // RC-M3 (Owner 02.12.2026): the preview switch alone sends nothing; every entry needs its release.
    expect(await (await GET(new Request("http://x/api/bestattung/checkliste?kind=germany&bundesland=BW"))).json()).toEqual({ preview: false });
    const { checklisteAntwort } = await import("@/lib/release/b-inhalte");
    const { bFreigabe } = await import("./helpers/b-freigabe");
    const ok = checklisteAntwort({ kind: "germany", bundesland: "BW" }, bFreigabe(true)) as { preview: true; entries: { bundesland: string[] }[] };
    expect(ok.preview).toBe(true);
    expect(ok.entries.every((e: { bundesland: string[] }) => e.bundesland.includes("BW"))).toBe(true);
    expect((await GET(new Request("http://x/api/bestattung/checkliste?kind=germany&bundesland=XX"))).status).toBe(400);
    expect((await GET(new Request("http://x/api/bestattung/checkliste?kind=moon"))).status).toBe(400);
  });

  it("page without preview: decision usable, no entries, neutral pointer instead", async () => {
    const d = withAnswers({});
    d.janazahWishes.burial = { ...deriveBurialDecision(d), first: { kind: "germany" }, bundesland: "BW" };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const { default: Page } = await import("@/app/dashboard/bestattung/page");
    render(<Page />);
    expect(await screen.findByTestId("burial-checklist-restricted")).toBeTruthy();
    expect(screen.queryAllByTestId("burial-checklist-entry")).toHaveLength(0);
    act(() => {
      fireEvent.click(screen.getByTestId("burial-alternative-none"));
    });
    expect(useAmanahStore.getState().janazahWishes.burial!.alternative.kind).toBe("none");
  });

  it("the checklist and letter data are imported only by the server modules", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? (n === "__tests__" ? [] : walk(join(dir, n))) : /\.tsx?$/.test(n) ? [join(dir, n)] : []));
    const importers = walk("src").filter((f) => /^import .*(checklisten-bestattung|schreibvorlagen-digital)\.json";$/m.test(readFileSync(f, "utf8")));
    expect(importers.sort()).toEqual(["src/lib/burial/checklist-data.ts", "src/lib/vorsorge/digital-letter-templates.ts"]);
  });
});
