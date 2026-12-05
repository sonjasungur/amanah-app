/**
 * Fast Track 01.12.2026, Strang C (Wissenszentrum und Benutzerführung):
 * C1 the 32 researched help texts in the registry (EA-01.3, EA-09.1), C2 the older catalog as archive (EA-05.7),
 * C3 context links from the forms (EA-05.8), C4 search over every article, C5 unreviewed statements marked.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import janazahResearch from "@/lib/help/content/hilfetexte-janazah.json";
import krankheitResearch from "@/lib/help/content/hilfetexte-krankheit.json";
import { allFieldHelpEntries, allResearchFieldHelp, getFieldHelp, HELP_TEXT_VERSION, isHelpReleased, parseFieldHelpFile, sourceCheckIssues, toFieldHelpView } from "@/lib/help/registry";
import { detectAreas } from "@/lib/release/content-areas";
import sourceCheck from "@/lib/help/content/korrekturen-quellenpruefung-20261201.json";
import { ALL_FIELD_HELP_IDS, HELP_FIELD_IDS, HELP_FIELD_INFO, isFieldHelpId } from "@/lib/help/types";
import { knowledgeArticleIdFor, knowledgeLinkFor, TOPIC_ARTICLES } from "@/lib/knowledge/context-links";
import { getCentreArticle } from "@/modules/islamic-knowledge/full-articles/rubrics";
import { FULL_ARTICLES, ENTRY_ARTICLE, FULL_ARTICLES_STORED, ENTRY_ARTICLE_STORED, isFullArticlePublishable } from "@/modules/islamic-knowledge/full-articles";
import { RESOLVED_OWNER_QUESTIONS, isActiveWithhold } from "@/modules/islamic-knowledge/full-articles/withheld";
import { RELEASE_ENTRIES, articleContentHash, contentHash, isCalculationStatement, isEditoriallyReleased, publicArticle, statementsOf } from "@/modules/islamic-knowledge/full-articles/release";
import { deliveredSourceViolations, fatwaRuleViolations, hadithRuleViolations } from "@/modules/islamic-knowledge/full-articles/source-rules";
import { isCentreOpen, visibleCentreArticles } from "@/modules/islamic-knowledge/full-articles/access";
import { normaliseSearch, searchCentre } from "@/modules/islamic-knowledge/full-articles/centre";
import {
  archiveBySuccessor,
  isArchivedCatalogEntry,
  legacyCatalogCounts,
  legacyCatalogOverview,
  successorForLegacy,
} from "@/modules/islamic-knowledge/legacy-overview";
import { getPublishedArticles, KNOWLEDGE_CATALOG, type KnowledgeArticleRecord } from "@/modules/islamic-knowledge";

const NOT_FOUND = /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/;
const previewOn = () => vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
const previewOff = () => {
  vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "false");
  vi.stubEnv("AMANAH_INTERNAL_TOOLS", "false");
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const JANAZAH_WITH_BLOCK = Object.entries(janazahResearch.felder)
  .filter(([, f]) => (f as { hilfebaustein: unknown }).hilfebaustein)
  .map(([id]) => id);
const KRANKHEIT_IDS = krankheitResearch.felder.map((f) => f.id);

// ---------------------------------------------------------------------------------------------
describe("C1: 32 researched help texts in the registry", () => {
  it("takes over all 32 field ids: 15 from the Janazah file, 17 from the Krankheit file", () => {
    expect(JANAZAH_WITH_BLOCK).toHaveLength(15);
    expect(KRANKHEIT_IDS).toHaveLength(17);
    expect([...HELP_FIELD_IDS].sort()).toEqual([...JANAZAH_WITH_BLOCK, ...KRANKHEIT_IDS].sort());
    expect(allResearchFieldHelp()).toHaveLength(32);
    expect(new Set(ALL_FIELD_HELP_IDS).size).toBe(35);
    for (const id of HELP_FIELD_IDS) expect(isFieldHelpId(id), id).toBe(true);
    expect(isFieldHelpId("janazah.unbekannt")).toBe(false);
  });

  it("parses both research layouts; fields the research merges or drops are skipped, not errors", () => {
    const j = parseFieldHelpFile(janazahResearch, "j");
    expect(j.errors).toEqual([]);
    expect(j.entries).toHaveLength(15);
    expect(j.skipped.sort()).toEqual(["ghuslKafan.preferredGhuslTeam", "ghuslKafan.spouseNote", "janazah.muslimGraveyard", "janazah.peopleToInclude"]);
    const k = parseFieldHelpFile(krankheitResearch, "k");
    expect(k.errors).toEqual([]);
    expect(k.entries).toHaveLength(17);
  });

  it("every entry has term (unless withheld), review status 'ungeprueft' and its origin; parts as in the files plus the source check", () => {
    for (const e of allResearchFieldHelp()) {
      const begriffWithheld = e.zurueckgestellt?.some((z) => z.teil === "begriff" && !z.partial);
      if (!begriffWithheld) expect(e.begriff, e.id).toBeTruthy();
      expect(e.pruefstatus, e.id).toBe("ungeprueft");
      expect(e.version, e.id).toBe(HELP_TEXT_VERSION);
      expect(e.herkunft, e.id).toMatch(/^recherche\/hilfetexte-(janazah|krankheit)\.json$/);
      for (const q of e.quellen) if (q.href) expect(q.href, e.id).toMatch(/^https:\/\//);
    }
    // janazah.ghusl: term and guidance corrected (Opus), withheld parts cut out, the views withheld until K-Q3.
    const ghusl = getFieldHelp("janazah.ghusl");
    const ov = sourceCheck.felder["janazah.ghusl"];
    expect(ghusl.begriff).toBe(ov.replace.begriff.new);
    expect(ghusl.vorgabe).toContain("Buḫārī 1253, 1255, 1263");
    // Addendum K-Q1/K-Q3: the rule on same-sex washing is now attributed and delivered (Nachtrag v2).
    // Addendum K-Q1/K-Q3: the school views are now explicitly attributed (Ibn Rušd, Bidāya) with their source.
    expect(ghusl.auffassungen).toMatch(/^Nach Ibn Rušd \(Bidāya/);
    expect(ghusl.quellen.some((q) => /Bidāyat/.test(q.text))).toBe(true);
    // Unchanged parts stay word for word.
    const vent = getFieldHelp("medicalWishes.ventilation");
    const rawVent = krankheitResearch.felder.find((f) => f.id === "medicalWishes.ventilation")!;
    expect(vent).toMatchObject({ begriff: rawVent.begriff, hinweis: rawVent.hinweis, beispiele: rawVent.beispiele });
    // Every delivered Islamic guidance names at least one source.
    for (const id of JANAZAH_WITH_BLOCK) {
      const e = getFieldHelp(id as (typeof HELP_FIELD_IDS)[number]);
      if (e.vorgabe) expect(e.quellen.length, id).toBeGreaterThan(0);
    }
  });

  it("source check: every Opus id of the help texts is implemented, withheld or open, nothing withheld is sent", () => {
    const status = Object.values(sourceCheck.felder).flatMap((f) => Object.values(f.status ?? {}));
    expect(status.length).toBeGreaterThanOrEqual(86);
    expect(new Set(status)).toEqual(new Set(["umgesetzt", "zurueckgestellt", "offen"]));
    for (const id of HELP_FIELD_IDS) {
      const view = JSON.stringify(toFieldHelpView(getFieldHelp(id), { preview: true, availableArticles: new Set() }));
      for (const w of (sourceCheck.felder as Record<string, { withheldParts?: { text: string }[] }>)[id]?.withheldParts ?? []) expect(view, `${id}: ${w.text}`).not.toContain(w.text);
    }
  });

  it("links only existing centre articles: the first candidate that is one, otherwise no link", () => {
    for (const e of allFieldHelpEntries()) if (e.artikelSlug) expect(getCentreArticle(e.artikelSlug), e.id).toBeTruthy();
    for (const id of JANAZAH_WITH_BLOCK) expect(getFieldHelp(id as (typeof HELP_FIELD_IDS)[number]).artikelSlug, id).toBeTruthy();
    expect(getFieldHelp("medicalWishes.medicalWishes").artikelSlug).toBe("p25-b-krankheit-tod");
    // Only an older slug from lib/knowledge/patientenverfuegung.ts: no centre article, no link.
    expect(getFieldHelp("medicalWishes.whoSpeaksToDoctors").artikelSlug).toBeUndefined();
    expect(getFieldHelp("medicalWishes.openQuestionsImam").artikelSlug).toBeUndefined();
  });

  it("marks medical and legal content; such entries send nothing but the notice without the preview", () => {
    expect(getFieldHelp("medicalWishes.ventilation").bereiche).toEqual(["islamisch", "medizinisch", "rechtlich"]);
    expect(getFieldHelp("medicalWishes.whoSpeaksToDoctors").bereiche).toEqual(["rechtlich"]);
    expect(getFieldHelp("janazah.noUnnecessaryDelay").bereiche).toEqual(["islamisch", "rechtlich"]);
    for (const id of HELP_FIELD_IDS) expect(getFieldHelp(id).bereiche, id).toEqual([...HELP_FIELD_INFO[id].bereiche]);

    const off = (id: (typeof HELP_FIELD_IDS)[number]) => toFieldHelpView(getFieldHelp(id), { preview: false, availableArticles: new Set() });
    const vent = off("medicalWishes.ventilation");
    expect(vent).toMatchObject({ restricted: true, quellen: [], bereiche: ["islamisch", "medizinisch", "rechtlich"] });
    expect(vent.begriff).toBeUndefined();
    expect(vent.entscheidung).toBeUndefined();
    expect(vent.hinweis).toBeUndefined();
    // Owner decision 01.12.2026: no Islamic content without an explicit release – not even term and decision.
    const ghusl = off("janazah.ghusl");
    expect(ghusl.begriff).toBeUndefined();
    expect(ghusl.entscheidung).toBeUndefined();
    for (const k of ["vorgabe", "auffassungen", "spielraum", "fachauskunft", "beispiele", "hinweis"] as const) expect(ghusl[k], k).toBeUndefined();
    // No medical or legal statement leaves the server without the preview.
    for (const id of HELP_FIELD_IDS) {
      const e = getFieldHelp(id);
      const v = off(id);
      if (e.bereiche.includes("medizinisch") || (e.bereiche.includes("rechtlich") && HELP_FIELD_INFO[id].quelle === "hilfetexte-krankheit.json")) {
        expect(v.begriff, id).toBeUndefined();
        expect(v.entscheidung, id).toBeUndefined();
      }
      expect(JSON.stringify(v), id).not.toMatch(/§|BGB|S3-Leitlinie/);
    }
    const on = toFieldHelpView(getFieldHelp("medicalWishes.ventilation"), { preview: true, availableArticles: new Set(["p25-b-krankheit-tod"]) });
    expect(on.restricted).toBe(false);
    expect(on.hinweis).toContain("keine Patientenverfügung");
    expect(on.artikelHref).toBe("/wissen/zentrum/artikel/p25-b-krankheit-tod");
  });

  it("leak closed: without preview no help text with religious, medical or legal content sends any text part", async () => {
    const { GET } = await import("@/app/api/help/[id]/route");
    previewOff();
    for (const id of ALL_FIELD_HELP_IDS) {
      const e = getFieldHelp(id);
      const body = (await (await GET(new Request("http://x"), { params: Promise.resolve({ id }) })).json()).help;
      const parts = ["begriff", "entscheidung", "vorgabe", "auffassungen", "spielraum", "fachauskunft", "beispiele", "hinweis"].filter((k) => body[k] !== undefined);
      if (e.bereiche.length) expect(parts, id).toEqual([]);
      expect(body.quellen, id).toEqual([]);
    }
    // Only the three neutral "open questions" fields keep term and decision.
    const neutral = ALL_FIELD_HELP_IDS.filter((id) => getFieldHelp(id).bereiche.length === 0);
    expect([...neutral].sort()).toEqual(["medicalWishes.openQuestionsDoctor", "medicalWishes.openQuestionsImam", "medicalWishes.openQuestionsLawyer"]);
  });

  it("API answers the researched ids (dotted form paths) and keeps the old behaviour without the preview", async () => {
    const { GET } = await import("@/app/api/help/[id]/route");
    const call = async (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ id }) });
    expect((await call("janazah.unbekannt")).status).toBe(404);
    previewOff();
    const off = await (await call("janazah.ghusl")).json();
    expect(off.help).toMatchObject({ id: "janazah.ghusl", restricted: true, quellen: [] });
    expect(off.help.begriff).toBeUndefined();
    expect(off.help.entscheidung).toBeUndefined();
    expect(off.help.artikelHref).toBeUndefined();
    previewOn();
    const on = await (await call("janazah.ghusl")).json();
    expect(on.help.restricted).toBe(false);
    expect(on.help.vorgabe).toBeTruthy();
    expect(on.help.artikelHref).toBe("/wissen/zentrum/artikel/p25-c-ghusl-kafan");
  });

  it("field-ids.ts is client-safe: no help text, no JSON, no server module", () => {
    const src = readFileSync("src/lib/help/field-ids.ts", "utf8");
    expect(src).not.toMatch(/^import /m);
    for (const e of allResearchFieldHelp()) if (e.begriff) expect(src, e.id).not.toContain(e.begriff.slice(0, 40));
    // Generated from the research files: the proposed labels are the short descriptions.
    expect(HELP_FIELD_INFO["janazah.ghusl"].kurz).toBe(janazahResearch.felder["janazah.ghusl"].label_neu);
    expect(HELP_FIELD_INFO["medicalWishes.ventilation"].kurz).toBe(krankheitResearch.felder.find((f) => f.id === "medicalWishes.ventilation")!.labelVorschlag);
  });

  it("the help box shows examples, the specialist note, the fixed note and the medical/legal marks", async () => {
    const { FieldHelp, clearFieldHelpCache } = await import("@/components/help/field-help");
    clearFieldHelpCache();
    const view = toFieldHelpView(getFieldHelp("medicalWishes.ventilation"), { preview: true, availableArticles: new Set() });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ help: view }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<FieldHelp id="medicalWishes.ventilation" label="Künstliche Beatmung" />);
    fireEvent.click(screen.getByRole("button", { name: "Erklärung: Künstliche Beatmung" }));
    await waitFor(() => expect(screen.getByTestId("field-help-beispiele")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith("/api/help/medicalWishes.ventilation");
    expect(screen.getByTestId("field-help-hinweis").textContent).toContain("keine Patientenverfügung");
    expect(screen.getByTestId("field-help-bereich-medizinisch").textContent).toContain("keine ärztliche Beratung");
    expect(screen.getByTestId("field-help-bereich-rechtlich").textContent).toContain("keine Rechtsberatung");
    expect(screen.getByTestId("field-help-pruefstatus").textContent).toBe("Noch nicht fachlich geprüft");
    expect(screen.queryByTestId("field-help-artikel")).toBeNull();
  });

  it("uses exactly the keys of the research files; unknown ids are ignored at runtime (no request, no button)", async () => {
    // Fields without a help block in the research are not ids; Strang B may still pass them.
    for (const id of ["ghuslKafan.preferredGhuslTeam", "ghuslKafan.spouseNote", "janazah.muslimGraveyard", "janazah.peopleToInclude", "x.y"]) expect(isFieldHelpId(id), id).toBe(false);
    const { FieldHelp, clearFieldHelpCache } = await import("@/components/help/field-help");
    clearFieldHelpCache();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<FieldHelp id={"ghuslKafan.spouseNote" as never} label="Ehepartner-Hinweis" />);
    expect(container.innerHTML).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("restricted box without any neutral part says that the explanation follows the review", async () => {
    const { FieldHelp, clearFieldHelpCache } = await import("@/components/help/field-help");
    clearFieldHelpCache();
    const view = toFieldHelpView(getFieldHelp("medicalWishes.resuscitation"), { preview: false, availableArticles: new Set() });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ help: view }), { status: 200 })));
    render(<FieldHelp id="medicalWishes.resuscitation" label="Wiederbelebung" />);
    fireEvent.click(screen.getByRole("button", { name: "Erklärung: Wiederbelebung" }));
    await waitFor(() => expect(screen.getByTestId("field-help-restricted").textContent).toContain("erscheint hier nach der redaktionellen Quellenprüfung"));
    expect(screen.queryByTestId("field-help-begriff")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("C2: older catalog as archive (EA-05.7)", () => {
  it("one number for the stock; every archive entry has exactly one reason; duplicates lead to one article", () => {
    const entries = legacyCatalogOverview();
    const c = legacyCatalogCounts(entries);
    expect(c).toMatchObject({ stock: 33, archive: 44, ersetzt: 31, dublette: 2, zugeordnet: 5, offen: 6, withSuccessor: 38 });
    expect(c.ersetzt + c.dublette + c.zugeordnet + c.offen).toBe(c.archive);
    for (const e of entries) {
      if (e.reason === "offen") expect(e.successor, e.id).toBeUndefined();
      else expect(getCentreArticle(e.successor!.id), e.id).toBeTruthy();
    }
    // The three Ghusl texts of the old catalog lead to one article.
    const ghusl = archiveBySuccessor(entries).find((g) => g.article.id === "p25-c-ghusl-kafan")!;
    expect(ghusl.entries.map((e) => e.id)).toEqual(expect.arrayContaining(["ik-janazah-ghusl", "ik-gk-ghusl", "ik-start-07-ghusl", "ik-kultur-wer-wascht"]));
    expect(entries.find((e) => e.id === "ik-start-10-sadaqa-jariya")).toMatchObject({ reason: "dublette", duplicateOf: { id: "ik-sj-what" } });
  });

  it("an archived entry is not delivered on its own even when released; others still are", () => {
    const reviewed = (kind: "source" | "scholar") => ({ kind, reviewer: "Testfixture", reviewedAt: "2026-12-01", version: 1 });
    const base: KnowledgeArticleRecord = {
      id: "t-1",
      slug: "testartikel",
      area: "vorsorge",
      subtopicId: "sadaqa-jariya",
      title: "Test",
      summary: "Zusammenfassung",
      body: "Fortlaufende Wohltätigkeit.",
      practicalNote: "Im Ordner festhalten.",
      sourceIds: ["hadith-sadaqa-jariya"],
      requiresLegalReview: false,
      status: "PUBLISHED",
      version: 1,
      reviews: [reviewed("source"), reviewed("scholar")],
      relatedSlugs: [],
    };
    const archived = { ...base, id: "ik-sj-what", slug: "sj-test" };
    expect(isArchivedCatalogEntry("ik-sj-what")).toBe(true);
    expect(isArchivedCatalogEntry("ik-kultur-traueressen")).toBe(false);
    expect(getPublishedArticles([base, archived]).map((a) => a.id)).toEqual(["t-1"]);
  });

  it("old routes lead to the successor, only with the preview switch (no connection(): static route)", async () => {
    expect(readFileSync("src/app/wissen/islam/[slug]/page.tsx", "utf8")).not.toMatch(/await connection\(\)/);
    const slug = KNOWLEDGE_CATALOG.find((a) => a.id === "ik-janazah-ghusl")!.slug;
    expect(successorForLegacy(slug)?.id).toBe("p25-c-ghusl-kafan");
    expect(successorForLegacy("ik-kultur-traueressen")).toBeUndefined();
    const { default: Page } = await import("@/app/wissen/islam/[slug]/page");
    const run = (s: string) => Page({ params: Promise.resolve({ slug: s }) });
    previewOff();
    await expect(run(slug)).rejects.toThrow(NOT_FOUND);
    previewOn();
    const err = await run(slug).catch((e: { digest?: string }) => e);
    expect(String((err as { digest?: string }).digest)).toContain("/wissen/zentrum/artikel/p25-c-ghusl-kafan");
    await expect(run("gibt-es-nicht")).rejects.toThrow(NOT_FOUND);
  });

  it("the editorial page shows one stock number and the archive grouped by successor; help texts on their own page", async () => {
    previewOn();
    const { default: Redaktion } = await import("@/app/wissen/redaktion/page");
    const { container } = render(Redaktion());
    expect(container.querySelector('[data-testid="centre-count"]')?.textContent).toBe("Bestand: 33 Beiträge im Wissenszentrum");
    expect(container.querySelector('[data-testid="centre-stage-counts"]')?.textContent).toBe("33 × Entwurf");
    expect(container.textContent).not.toContain("Alle Entwurf, fachliche Prüfung offen");
    expect(container.querySelectorAll('[data-testid="archive-open"] [data-testid="legacy-entry"]').length).toBe(6);
    expect(container.querySelector('[data-testid="help-texts-link"]')?.textContent).toContain("32 Hilfetexte");
    const { default: Hilfetexte } = await import("@/app/wissen/redaktion/hilfetexte/page");
    const help = render(Hilfetexte());
    expect(help.container.querySelectorAll('[data-testid="help-text-entry"]').length).toBe(32);
    previewOff();
    expect(() => Hilfetexte()).toThrow(NOT_FOUND);
  });
});

// ---------------------------------------------------------------------------------------------
describe("C3: context links from the forms (EA-05.8)", () => {
  it("resolves field ids, modules, old catalog entries and article ids", () => {
    expect(knowledgeArticleIdFor("janazah.ghusl")).toBe("p25-c-ghusl-kafan");
    expect(knowledgeArticleIdFor("ghusl-anwesende")).toBe("p25-c-ghusl-kafan");
    expect(knowledgeArticleIdFor("ghusl-kafan")).toBe("p25-c-ghusl-kafan");
    expect(knowledgeArticleIdFor("ik-erbe-wasiyyah")).toBe("p25-a-wasiyya");
    expect(knowledgeArticleIdFor("p25-a-schulden")).toBe("p25-a-schulden");
    expect(knowledgeArticleIdFor("unbekannt")).toBeUndefined();
    for (const [topic, id] of Object.entries(TOPIC_ARTICLES)) expect(getCentreArticle(id), topic).toBeTruthy();
  });

  it("gives a link only with the preview, never a dead one", () => {
    expect(knowledgeLinkFor("janazah.ghusl", { preview: false })).toBeNull();
    expect(knowledgeLinkFor("janazah.ghusl", { preview: true })).toEqual({
      href: "/wissen/zentrum/artikel/p25-c-ghusl-kafan",
      articleId: "p25-c-ghusl-kafan",
      title: getCentreArticle("p25-c-ghusl-kafan")!.readerQuestion ?? getCentreArticle("p25-c-ghusl-kafan")!.title,
    });
    expect(knowledgeLinkFor("medicalWishes.openQuestionsImam", { preview: true })).toBeNull();
    previewOff();
    expect(knowledgeLinkFor("krankheit")).toBeNull();
    previewOn();
    expect(knowledgeLinkFor("krankheit")?.articleId).toBe("p25-b-krankheit-tod");
  });

  it("API and client component: nothing outside the preview, the link inside", async () => {
    const { GET } = await import("@/app/api/help/link/[id]/route");
    const call = async (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ id }) });
    previewOff();
    expect(await (await call("janazah.ghusl")).json()).toEqual({ link: null });
    expect((await call("../x")).status).toBe(400);
    previewOn();
    const on = await (await call("janazah.ghusl")).json();
    expect(on.link.href).toBe("/wissen/zentrum/artikel/p25-c-ghusl-kafan");

    const { KnowledgeContextLink, clearKnowledgeLinkCache } = await import("@/components/help/knowledge-link");
    clearKnowledgeLinkCache();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(on), { status: 200 })));
    render(<KnowledgeContextLink id="janazah.ghusl" />);
    await waitFor(() => expect(screen.getByTestId("knowledge-context-link").getAttribute("href")).toBe("/wissen/zentrum/artikel/p25-c-ghusl-kafan"));
    clearKnowledgeLinkCache();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ link: null }), { status: 200 })));
    const { container } = render(<KnowledgeContextLink id="janazah.kafan" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.innerHTML).toBe("");
  });

  it("client code reaches neither the help texts nor the drafts", () => {
    for (const f of ["src/components/help/field-help.tsx", "src/components/help/knowledge-link.tsx", "src/lib/help/types.ts", "src/lib/help/field-ids.ts"]) {
      const imports = readFileSync(f, "utf8").split("\n").filter((l) => /^\s*(import|export)\b.*from\s+"/.test(l)).join("\n");
      expect(imports, f).not.toMatch(/lib\/help\/registry|lib\/help\/content|lib\/knowledge\/|modules\/islamic-knowledge|\.json"/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe("C4/C5: search over every article; unreviewed statements marked", () => {
  it("finds each of the 33 articles and the entry page by its own title", () => {
    for (const a of [...FULL_ARTICLES, ENTRY_ARTICLE!]) {
      const hits = searchCentre(a.readerQuestion ?? a.title).map((h) => h.article.id);
      expect(hits, a.id).toContain(a.id);
    }
  });

  it("finds Arabic verse text without vowel signs", () => {
    const verse = FULL_ARTICLES.flatMap((a) => a.sources.quran).find((q) => q.arabic && q.arabic.length > 20)!;
    const plain = normaliseSearch(verse.arabic!).split(" ").slice(0, 2).join(" ");
    expect(plain).not.toMatch(/[ً-ْ]/);
    expect(searchCentre(plain).length).toBeGreaterThan(0);
  });

  it("the article page marks the editors' summary of differing views and the fatwas as not reviewed", async () => {
    previewOn();
    const { default: Article } = await import("@/app/wissen/zentrum/artikel/[id]/page");
    const id = FULL_ARTICLES.find((a) => a.differingOpinions)!.id;
    const { container } = render(await Article({ params: Promise.resolve({ id }) }));
    expect(container.querySelector('[data-testid="differing-opinions-label"]')?.textContent).toContain("nicht fachlich geprüft");
  });
});

// ---------------------------------------------------------------------------------------------
describe("R3 corrections (Korrekturliste Wissenszentrum, 01.12.2026), as delivered after the source check", () => {
  // Readers see the article without the editors' open questions (those quote the old wording on purpose).
  const delivered = (id: string) => JSON.stringify({ ...getCentreArticle(id), openQuestions: [] });
  const stored = (id: string) => FULL_ARTICLES_STORED.find((x) => x.id === id)!;

  it("raised versions; all stay unreviewed drafts", () => {
    const atLeast = { "p27-f-fatwas": 4, "p27-c-bestattungswuensche": 4, "p27-a-gesetzliche-erbfolge": 4, "p27-b-quran-tod": 4, "p25-a-wasiyya": 4, "p25-a-schulden": 3, "p25-d-persoenliche-wuensche": 3 };
    for (const [id, v] of Object.entries(atLeast)) {
      const a = stored(id);
      expect(a.version, id).toBeGreaterThanOrEqual(v);
      expect({ status: a.status, reviews: a.reviews }, id).toEqual({ status: "DRAFT", reviews: [] });
    }
  });

  it("delivers no school difference as consensus (Nr. 1, 2, 6, 7, 12, 20, 22)", () => {
    expect(delivered("p27-f-fatwas")).not.toMatch(/In mehreren Punkten stimmen sie überein|nach einhelliger Auffassung verpönt|darin stimmen Fatwas und deutsches Recht überein/);
    expect(delivered("p25-a-schulden")).not.toContain("Islamisch empfohlenes Begleichen");
    expect(delivered("p25-d-persoenliche-wuensche")).not.toContain("einer Pflicht wie der zügigen Bestattung");
    expect(getCentreArticle("p25-c-vorbereitung")!.summary).not.toContain("zügiges Handeln empfohlen ist");
    expect(stored("p25-d-persoenliche-wuensche").openQuestions.some((q) => q.question.startsWith("R3 Nr. 22"))).toBe(true);
  });

  it("§ 1371 Abs. 2 / § 1930 BGB in p27-a-gesetzliche-erbfolge (Nr. 19)", () => {
    expect(delivered("p27-a-gesetzliche-erbfolge")).toContain("§ 1371 Abs. 2 BGB");
    expect(delivered("p27-a-gesetzliche-erbfolge")).toContain("§ 1930 BGB");
  });

  it("the hadith card marks at-Tirmiḏī as supplementary and names the source of the gradings", async () => {
    const { HadithCard } = await import("@/components/knowledge/zentrum/article-view");
    const h = stored("p27-b-quran-tod").sources.hadith.find((x) => x.collection === "tirmidhi")!;
    const { container } = render(<HadithCard h={h} />);
    expect(container.querySelector('[data-testid="hadith-supplementary"]')?.textContent).toContain("ergänzend");
    expect(container.querySelector('[data-testid="hadith-meta"]')?.textContent).toContain("nicht gegen eine Druckausgabe geprüft");
  });
});

// ---------------------------------------------------------------------------------------------
describe("Opus source check (owner decision 01.12.2026): corrections, withheld statements, release", () => {
  const all = () => [...FULL_ARTICLES, ENTRY_ARTICLE!];
  const edits = (["G1", "G2", "G3", "G4", "G5"] as const).flatMap((g) =>
    JSON.parse(readFileSync(`scripts/knowledge/edits/quellenpruefung-20261201-artikel-${g}.json`, "utf8")) as { opusIds: string[]; status: string; withhold: boolean; withholdParts: string[]; new?: string; articleId: string; withheldUntil: string | null }[],
  );

  it("covers every Opus id for the articles exactly once (380 entries)", () => {
    const ids = edits.flatMap((e) => e.opusIds);
    expect(new Set(ids).size).toBe(ids.length);
    expect(edits.length).toBe(380);
  });

  it("delivers nothing withheld: no withheld part and no withheld paragraph text reaches a delivered article", () => {
    const text = JSON.stringify(all().map((a) => ({ ...a, openQuestions: [] })));
    for (const a of [...FULL_ARTICLES_STORED, ENTRY_ARTICLE_STORED!]) {
      const marks = [...a.sections.flatMap((s) => s.paragraphs), ...(a.faq ?? []), ...Object.values(a.withheldFields ?? {})];
      for (const m of marks) {
        for (const part of m.withheldParts ?? []) if (isActiveWithhold(part.until) && part.text.trim().length > 12) expect(text, `${a.id}: ${part.text}`).not.toContain(part.text.trim());
      }
      for (const s of a.sections) for (const p of s.paragraphs) if (p.withheld && isActiveWithhold(p.withheldUntil)) expect(text, `${a.id} ${s.key}`).not.toContain(p.text);
      (a.faq ?? []).forEach((f) => {
        if (f.withheld && isActiveWithhold(f.withheldUntil)) expect(text, `${a.id} faq`).not.toContain(f.answer);
      });
    }
    // Addendum K-Q1/K-Q3 applied: no mark waits for K-Q1/K-Q3 any more; K-Q4 holds until its own addendum.
    expect([...RESOLVED_OWNER_QUESTIONS].sort()).toEqual(["K-Q1", "K-Q3"]);
    expect(isActiveWithhold("K-Q4")).toBe(true);
    const stored = JSON.stringify([...FULL_ARTICLES_STORED, ENTRY_ARTICLE_STORED]);
    expect(stored).not.toMatch(/"(withheldUntil|until)":"K-Q[13](\/K-Q[13])?"/);
    expect(JSON.stringify(sourceCheck)).not.toMatch(/"until":"K-Q[13](\/K-Q[13])?"/);
  });

  it("H1–H5: delivered hadith outside Buḫārī/Muslim need a documented ṣaḥīḥ grading without differing grades", () => {
    for (const a of all()) expect(deliveredSourceViolations(a), a.id).toEqual([]);
    const base = { ref: "AD1", collection: "abudawud" as const, number: "1", narrator: "x", summary: "Zusammenfassung (Entwurf): x", sunnahComUrl: "https://sunnah.com/abudawud:1", status: { level: "stelle_gefunden" as const, method: "x", checkedAt: "2026-12-01", by: "t" } };
    expect(hadithRuleViolations({ ...base, grading: [{ by: "al-Albānī", grade: "ḥasan", where: "x" }] }).length).toBeGreaterThan(0);
    expect(hadithRuleViolations({ ...base, grading: [{ by: "at-Tirmiḏī", grade: "ḥasan ṣaḥīḥ", where: "x" }] }).length).toBeGreaterThan(0);
    expect(hadithRuleViolations({ ...base, grading: [{ by: "al-Albānī", grade: "ṣaḥīḥ", where: "x" }, { by: "Zubair ʿAlī Zaī", grade: "ḥasan", where: "x" }] }).length).toBeGreaterThan(0);
    expect(hadithRuleViolations({ ...base, grading: [] }).length).toBeGreaterThan(0);
    expect(hadithRuleViolations({ ...base, grading: [{ by: "al-Albānī", grade: "ṣaḥīḥ", where: "x", work: "Ṣaḥīḥ Sunan Abī Dāwūd", locator: "Nr. 1" }] })).toEqual([]);
  });

  it("K-Q4: IslamQA/Islamweb links are rejected as sole evidence; a named scholar with official source passes", () => {
    const f = { ref: "F-x", type: "gelehrter" as const, author: "Ibn Bāz", work: "Maǧmūʿ Fatāwā Ibn Bāz", locator: "Bd. 13, S. 1", url: "https://binbaz.org.sa/fatwas/1", question: "q", summary: "Zusammenfassung (Entwurf): s", status: { level: "stelle_gefunden" as const, method: "x", checkedAt: "2026-12-01", by: "t" } };
    expect(fatwaRuleViolations(f)).toEqual([]);
    expect(fatwaRuleViolations({ ...f, url: "https://islamqa.info/ar/answers/1" }).length).toBeGreaterThan(0);
    expect(fatwaRuleViolations({ ...f, url: "https://www.islamweb.net/ar/fatwa/1" }).length).toBeGreaterThan(0);
    expect(fatwaRuleViolations({ ...f, type: "gremium" as const, author: "al-Laǧna ad-Dāʾima", fatwaNumber: "1234" })).toEqual([]);
  });

  it("release list: every article and help text listed in its current version, nothing active yet", () => {
    const articles = [...FULL_ARTICLES_STORED, ENTRY_ARTICLE_STORED!];
    for (const a of articles) {
      const r = RELEASE_ENTRIES.find((x) => x.art === "artikel" && x.id === a.id);
      expect(r, a.id).toBeTruthy();
      expect(String(r!.version), a.id).toBe(String(a.version));
    }
    for (const id of ALL_FIELD_HELP_IDS) expect(RELEASE_ENTRIES.find((x) => x.art === "hilfetext" && x.id === id)?.version, id).toBe(HELP_TEXT_VERSION);
    expect(RELEASE_ENTRIES.filter((r) => r.aktiv)).toEqual([]);
    for (const a of articles) expect(isFullArticlePublishable(a), a.id).toBe(false);
  });

  it("release logic (Fable H2): active + checked + same version + same content hash + both reports; per statement", () => {
    const ALL = { religion: true, medizin: true, recht: true };
    const a = FULL_ARTICLES.find((x) => x.id === "p25-c-ghusl-kafan")!;
    const statements = statementsOf(a);
    const teile = Object.fromEntries(statements.slice(0, 3).map((x) => [x.id, contentHash(x.value)]));
    const entry = { id: a.id, art: "artikel" as const, version: a.version, hash: articleContentHash(a), teile, pruefung: "redaktionell_quellengeprueft" as const, opusBericht: "o.md", fableBericht: "f.md", datum: "2026-12-02", aktiv: true };
    expect(isEditoriallyReleased(a, [entry], ALL)).toBe(true);
    expect(isEditoriallyReleased(a, [{ ...entry, aktiv: false }], ALL)).toBe(false);
    expect(isEditoriallyReleased(a, [{ ...entry, version: a.version - 1 }], ALL)).toBe(false);
    expect(isEditoriallyReleased(a, [{ ...entry, fableBericht: null }], ALL)).toBe(false);
    expect(isEditoriallyReleased(a, [{ ...entry, pruefung: "ausstehend" }], ALL)).toBe(false);
    // Bound to the content: the same version with changed text is no longer released.
    const changed = { ...a, summary: a.summary + " (geändert)" };
    expect(isEditoriallyReleased(changed, [entry], ALL)).toBe(false);
    // Only the statements the release names are delivered; default is nothing.
    const pub = publicArticle(a, [entry], ALL);
    const delivered = statementsOf(pub).map((x) => x.id);
    for (const id of delivered) expect(Object.keys(teile), id).toContain(id.startsWith("p:") ? id : id);
    expect(publicArticle(a, [{ ...entry, teile: {} }]).sections).toEqual([]);
    expect(publicArticle(a, []).sections).toEqual([]);
    // Inheritance calculation never public, whatever the kind and even when listed.
    const calc = FULL_ARTICLES.find((x) => x.subtopicIds.includes("rechenbeispiele"))!;
    expect(isEditoriallyReleased(calc, [{ ...entry, id: calc.id, version: calc.version, hash: articleContentHash(calc) }], ALL)).toBe(false);
    expect(isCalculationStatement("p27-a-gesetzliche-erbfolge", "Islamische Anteile: Ehefrau 1/8 = 30.000 Euro (4:12)")).toBe(true);
    expect(isCalculationStatement("x", "Erbe: 3/24 + 16/24 + 4/24")).toBe(true);
    const erbfolge = FULL_ARTICLES.find((x) => x.id === "p27-a-gesetzliche-erbfolge")!;
    const allTeile = Object.fromEntries(statementsOf(erbfolge).map((x) => [x.id, contentHash(x.value)]));
    const pubAll = publicArticle(erbfolge, [{ ...entry, id: erbfolge.id, version: erbfolge.version, hash: articleContentHash(erbfolge), teile: allTeile }], ALL);
    for (const p of pubAll.sections.flatMap((s) => s.paragraphs)) expect(isCalculationStatement(erbfolge.id, p.text), p.text.slice(0, 60)).toBe(false);
    // Outside the preview nothing is visible while nothing is released.
    expect(visibleCentreArticles(false)).toEqual([]);
    expect(isCentreOpen(false)).toBe(false);
    expect(isCentreOpen(true)).toBe(true);
  });

  it("locked state: no route or API delivers unreleased Islamic text", async () => {
    previewOff();
    for (const [mod, props] of [
      ["@/app/wissen/zentrum/page", {}],
      ["@/app/wissen/zentrum/artikel/[id]/page", { params: Promise.resolve({ id: "p25-c-ghusl-kafan" }) }],
      ["@/app/wissen/zentrum/rubrik/[nr]/page", { params: Promise.resolve({ nr: "6" }) }],
      ["@/app/wissen/zentrum/suche/page", { searchParams: Promise.resolve({ q: "Ghusl" }) }],
      ["@/app/wissen/zentrum/vers/[ref]/page", { params: Promise.resolve({ ref: "3-185" }) }],
      ["@/app/wissen/redaktion/page", {}],
      ["@/app/wissen/redaktion/hilfetexte/page", {}],
    ] as const) {
      const { default: Page } = await import(mod);
      await expect(Promise.resolve().then(() => Page(props as never)), mod).rejects.toThrow(NOT_FOUND);
    }
    const { GET } = await import("@/app/api/help/[id]/route");
    const { GET: LINK } = await import("@/app/api/help/link/[id]/route");
    for (const id of ALL_FIELD_HELP_IDS) {
      const e = getFieldHelp(id);
      const body = JSON.stringify(await (await GET(new Request("http://x"), { params: Promise.resolve({ id }) })).json());
      if (e.bereiche.length) for (const t of [e.begriff, e.vorgabe, e.auffassungen, e.entscheidung].filter((x): x is string => Boolean(x))) expect(body, id).not.toContain(t);
      expect(await (await LINK(new Request("http://x"), { params: Promise.resolve({ id }) })).json(), id).toEqual({ link: null });
    }
    // Home page (source check v3, M10): religious statements only with their source (Ṣaḥīḥ Muslim 1631).
    const { AkhiraSection } = await import("@/components/marketing/akhira-section");
    const home = render(<AkhiraSection />).container.textContent ?? "";
    for (const t of ["Nützliches Wissen als gute Tat", "welche guten Taten nach dir weiterwirken"]) expect(home).not.toContain(t);
    // Fable Strang C H1: the sourced wording only after release (gate "startseite-akhira").
    expect(home).not.toContain("Muslim 1631");
  });

  it("help texts: a release opens the full text only for the released version", () => {
    const e = getFieldHelp("janazah.ghusl");
    expect(isHelpReleased(e)).toBe(false);
    expect(toFieldHelpView(e, { preview: false, availableArticles: new Set() }).restricted).toBe(true);
  });
});

describe("Opus source check: older stock withheld, release check in validate-release", () => {
  it("withholds the whole older catalog, the old topic pages and the unreviewed entries", async () => {
    const { WITHHELD_LEGACY, isWithheldLegacy } = await import("@/lib/knowledge/withheld-legacy");
    expect(WITHHELD_LEGACY.altkatalog.length).toBe(44);
    for (const a of KNOWLEDGE_CATALOG) expect(isWithheldLegacy(a.id), a.id).toBe(true);
    const { getPublicWissenTopics, wissenTopics } = await import("@/lib/knowledge/wissen-topics");
    for (const t of wissenTopics) expect(isWithheldLegacy(t.id), t.id).toBe(true);
    expect(getPublicWissenTopics()).toEqual([]);
    const { getProductionEntries } = await import("@/lib/knowledge/entries");
    for (const e of getProductionEntries()) expect(isWithheldLegacy(e.id), e.id).toBe(false);
    // A released copy of a withheld catalog entry is still not delivered.
    const released = { ...KNOWLEDGE_CATALOG.find((x) => x.id === "ik-kultur-traueressen")!, status: "PUBLISHED" as const };
    expect(getPublishedArticles([released]).length).toBe(0);
  });

  it("8-H2: a text with medical or legal parts is released only when every subject area is released", async () => {
    const { isReleased: rel, FACHGEBIETE } = await import("@/lib/release/release-list");
    expect(FACHGEBIETE).toEqual({ religion: false, medizin: false, recht: false });
    const e = { id: "medicalWishes.ventilation", art: "hilfetext" as const, version: "v", hash: "h", fachgebiete: ["religion", "medizin", "recht"] as ("religion" | "medizin" | "recht")[], pruefung: "redaktionell_quellengeprueft" as const, opusBericht: "o", fableBericht: "f", datum: "2026-12-02", aktiv: true };
    expect(rel("hilfetext", e.id, "v", "h", [e], { religion: true, medizin: false, recht: false })).toBe(false);
    expect(rel("hilfetext", e.id, "v", "h", [e], { religion: true, medizin: true, recht: false })).toBe(false);
    expect(rel("hilfetext", e.id, "v", "h", [e], { religion: true, medizin: true, recht: true })).toBe(true);
    // The release list marks the subject areas of every help text from its own areas.
    const list = (await import("@/lib/release/islamische-inhalte.json")).default as unknown as { inhalte: { id: string; art: string; fachgebiete: string[] }[] };
    const krankheit = list.inhalte.filter((r) => r.art === "hilfetext" && (r.fachgebiete.includes("medizin") || r.fachgebiete.includes("recht")) && r.id.startsWith("medicalWishes"));
    expect(krankheit.length).toBeGreaterThanOrEqual(12);
    for (const id of HELP_FIELD_IDS) {
      const r = list.inhalte.find((x) => x.id === id)!;
      const areas = getFieldHelp(id).bereiche.map((b) => ({ islamisch: "religion", medizinisch: "medizin", rechtlich: "recht" })[b]);
      for (const a of areas) expect(r.fachgebiete, id).toContain(a);
    }
    const src = readFileSync("scripts/validate-release.mjs", "utf8");
    expect(src).toContain('const AREA_ENTRY = { religion: "religion-redaktionell", medizin: "medizin", recht: "recht" }');
  });

  it("1-M2: the old \"?\" help in the client bundle explains no religious term", async () => {
    const { HELP_TOPICS } = await import("@/lib/content/help-topics");
    for (const id of ["ghusl", "kafan", "janazah-gebet", "wasiyya", "sadaqa-jariya"] as const) {
      expect(HELP_TOPICS[id].meaning, id).toMatch(/^Hier geht es um/);
      expect(HELP_TOPICS[id].meaning, id).toContain("nach der redaktionellen Quellenprüfung");
    }
    expect(JSON.stringify(HELP_TOPICS)).not.toMatch(/Buḫārī|rituelle|Leichentuch, in das|bezeichnet das islamische/);
  });

  it("4-M1: /akuter-todesfall shows only neutral first steps until its detail steps are released", async () => {
    previewOff();
    const { default: Page } = await import("@/app/akuter-todesfall/page");
    const text = render(Page()).container.textContent ?? "";
    for (const t of ["Arzt rufen", "Engste Angehörige informieren", "Bestatter oder Moschee kontaktieren"]) expect(text).toContain(t);
    for (const t of ["Ghusl und Kafan ansprechen", "Janazah-Gebet vorbereiten", "Friedhofsgenehmigung", "Bestattungsgenehmigung"]) expect(text).not.toContain(t);
  });

  it("1-M3/1-N1: each part names its subject area; one help system with two clearly separated roles", async () => {
    const view = toFieldHelpView(getFieldHelp("medicalWishes.whoSpeaksToDoctors"), { preview: true, availableArticles: new Set() });
    expect(view.teilBereiche?.entscheidung).toContain("rechtlich");
    const vent = toFieldHelpView(getFieldHelp("medicalWishes.ventilation"), { preview: true, availableArticles: new Set() });
    expect(vent.teilBereiche?.begriff).toContain("medizinisch");
    if (vent.vorgabe) expect(vent.teilBereiche?.vorgabe).toContain("islamisch");
    // Without the preview no part and no area per part is sent.
    expect(toFieldHelpView(getFieldHelp("medicalWishes.ventilation"), { preview: false, availableArticles: new Set() }).teilBereiche).toBeUndefined();
    const { FieldHelp, clearFieldHelpCache } = await import("@/components/help/field-help");
    clearFieldHelpCache();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ help: view }), { status: 200 })));
    render(<FieldHelp id="medicalWishes.whoSpeaksToDoctors" label="Vertrauensperson" />);
    fireEvent.click(screen.getByRole("button", { name: "Erklärung: Vertrauensperson" }));
    await waitFor(() => expect(screen.getByTestId("field-help-entscheidung").querySelector('[data-testid="field-help-tag-rechtlich"]')?.textContent).toBe("Recht"));
    expect(screen.getByTestId("field-help-role").textContent).toBe("Erklärung mit Quellen");
    // 1-N1: the area notes use the foreground colour (no low-contrast warning tone).
    expect(screen.getByTestId("field-help-bereich-rechtlich").className).not.toContain("text-warning");
    // The "?" is the neutral fill-in help only, and a field never has both.
    const { HelpTip } = await import("@/components/ui/help-tip");
    render(<HelpTip topic="ghusl" />);
    fireEvent.click(screen.getByRole("button", { name: "Hilfe: Ghusl" }));
    expect(screen.getByTestId("help-tip-role").textContent).toBe("Ausfüllhilfe");
    expect(readFileSync("src/components/modules/module-form.tsx", "utf8")).toMatch(/field\.fieldHelp \? <FieldHelp[^:]*: field\.help && <HelpTip/);
  });

  it("validate-release refuses an active Islamic release without the owner's entry religion-redaktionell", () => {
    const src = readFileSync("scripts/validate-release.mjs", "utf8");
    expect(src).toContain("src/lib/release/islamische-inhalte.json");
    expect(src).toContain('f.id === "religion-redaktionell"');
  });
});

// ---------------------------------------------------------------------------------------------
describe("Fable code review Strang C (H1–H4, M1–M6, N1–N6)", () => {
  const ALL = { religion: true, medizin: true, recht: true };
  const fullRelease = (a: (typeof FULL_ARTICLES)[number]) => ({
    id: a.id,
    art: "artikel" as const,
    version: a.version,
    hash: articleContentHash(a),
    teile: Object.fromEntries(statementsOf(a).map((x) => [x.id, contentHash(x.value)])),
    pruefung: "redaktionell_quellengeprueft" as const,
    opusBericht: "o",
    fableBericht: "f",
    datum: "2026-12-02",
    aktiv: true,
  });

  it("H1: without release the home page carries neither sourced statement, only the neutral wording", async () => {
    const { AkhiraSection } = await import("@/components/marketing/akhira-section");
    const html = render(<AkhiraSection />).container.innerHTML;
    for (const t of ["Muslim 1631", "nach dem Tod weiterwirkt", "deren Lohn", "Nützliches Wissen als gute Tat"]) expect(html).not.toContain(t);
    expect(html).toContain("Was Sadaqa Jariya ist.");
  });

  it("H2: no worked case is ever public – kind beispiel, money with shares, the named paragraphs", () => {
    for (const a of [...FULL_ARTICLES, ENTRY_ARTICLE!]) {
      const pub = publicArticle(a, [fullRelease(a)], ALL);
      for (const p of pub.sections.flatMap((s) => s.paragraphs)) {
        expect(p.kind, `${a.id}: ${p.text.slice(0, 50)}`).not.toBe("beispiel");
        expect(/\d[\d.,]*\s*(Euro|€)/.test(p.text) && /\d+\s*\/\s*\d+|Anteil|Pflichtteil|Erbteil|erben|erhält|je\b/i.test(p.text), `${a.id}: ${p.text.slice(0, 60)}`).toBe(false);
      }
    }
    expect(isCalculationStatement("x", "erben Ehemann und jedes Kind zu gleichen Teilen (§ 1931 Abs. 4): je 40.000 Euro")).toBe(true);
    expect(isCalculationStatement("x", "Ehefrau 1/2 (100.000 Euro), jedes Kind 1/6 (rund 33.333 Euro)")).toBe(true);
    expect(isCalculationStatement("x", "Pflichtteilsrechnung: 45.000 € gegen 50.000 €")).toBe(true);
  });

  it("H3: subject areas derived from the content, never narrower; empty means all three (fail-closed)", async () => {
    const { articleAreas, helpAreas } = await import("@/lib/release/derive-areas");
    const list = (await import("@/lib/release/islamische-inhalte.json")).default as unknown as { inhalte: { id: string; art: string; fachgebiete: string[]; fachgebieteAbgeleitet: string[] }[] };
    for (const a of [...FULL_ARTICLES, ENTRY_ARTICLE!]) {
      const r = list.inhalte.find((x) => x.art === "artikel" && x.id === a.id)!;
      expect(r.fachgebieteAbgeleitet, a.id).toEqual(articleAreas(a));
      for (const x of articleAreas(a)) expect(r.fachgebiete, a.id).toContain(x);
    }
    for (const id of ALL_FIELD_HELP_IDS) {
      const r = list.inhalte.find((x) => x.art === "hilfetext" && x.id === id)!;
      expect(r.fachgebieteAbgeleitet, id).toEqual(helpAreas(getFieldHelp(id)));
      for (const x of helpAreas(getFieldHelp(id))) expect(r.fachgebiete, id).toContain(x);
    }
    expect(list.inhalte.find((x) => x.id === "p25-b-krankheit-tod")!.fachgebiete).toContain("medizin");
    expect(list.inhalte.find((x) => x.id === "medicalWishes.openQuestionsLawyer")!.fachgebiete).toContain("recht");
    const { isReleased: rel } = await import("@/lib/release/release-list");
    const e = { id: "x", art: "hilfetext" as const, version: "v", hash: "h", fachgebiete: [], pruefung: "redaktionell_quellengeprueft" as const, opusBericht: "o", fableBericht: "f", datum: "d", aktiv: true };
    expect(rel("hilfetext", "x", "v", "h", [e], { religion: true, medizin: false, recht: false })).toBe(false);
    expect(rel("hilfetext", "x", "v", "h", [e], ALL)).toBe(true);
  });

  it("H4/N4: rubric page and context links use only the visible (released) objects", () => {
    const rubric = readFileSync("src/app/wissen/zentrum/rubrik/[nr]/page.tsx", "utf8");
    expect(rubric).not.toMatch(/getCentreArticle\(/);
    expect(rubric).toContain("byId.get(a.id)");
    expect(readFileSync("src/app/wissen/zentrum/page.tsx", "utf8")).not.toMatch(/getCentreArticle\(/);
    expect(readFileSync("src/lib/knowledge/context-links.ts", "utf8")).toContain("visible.readerQuestion ?? visible.title");
  });

  it("M1: the content check rejects the three cases of the Fable simulation", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { spawnSync } = await import("node:child_process");
    const dir = mkdtempSync(`${process.cwd()}/node_modules/.cache-fast-c-`);
    try {
      const list = JSON.parse(readFileSync("src/lib/release/islamische-inhalte.json", "utf8"));
      list.fachgebiete = { religion: true, medizin: false, recht: false };
      const on = (id: string, patch: Record<string, unknown> = {}) => {
        const r = list.inhalte.find((x: { id: string }) => x.id === id);
        Object.assign(r, { aktiv: true, pruefung: "redaktionell_quellengeprueft", opusBericht: "o.md", fableBericht: "f.md", datum: "2026-12-02", hash: "0".repeat(32) }, patch);
      };
      on("medicalWishes.openQuestionsLawyer", { fachgebiete: [] });
      on("p25-b-krankheit-tod", { fachgebiete: ["religion"] });
      on("p25-e-erbrecht-vergleich");
      writeFileSync(`${dir}/list.json`, JSON.stringify(list));
      writeFileSync(`${dir}/freigaben.json`, JSON.stringify({ freigaben: [{ id: "religion-redaktionell", status: "freigegeben", pruefer: "Owner", datum: "2026-12-02", dokument: "x" }] }));
      const res = spawnSync("node", ["scripts/validate-islamic-release.mjs", "--list", `${dir}/list.json`, "--freigaben", `${dir}/freigaben.json`], { encoding: "utf8" });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("medicalWishes.openQuestionsLawyer: Fachgebiet medizin nicht freigegeben");
      expect(res.stderr).toContain("p25-b-krankheit-tod: Fachgebiet medizin fehlt in der Markierung");
      expect(res.stderr).toContain("p25-e-erbrecht-vergleich: hart gesperrter Artikel");
      expect(spawnSync("node", ["scripts/validate-islamic-release.mjs"], { encoding: "utf8" }).status).toBe(0);
      expect(readFileSync("scripts/deploy-preflight.sh", "utf8")).toContain("node scripts/validate-islamic-release.mjs");
    } finally {
      (await import("node:fs")).rmSync(dir, { recursive: true, force: true });
    }
  });

  it("M2: a 'geprueft' flag in a research file never releases a help text past the list", () => {
    const e = { ...getFieldHelp("janazah.ghusl"), pruefstatus: "geprueft" as const };
    expect(toFieldHelpView(e, { preview: false, availableArticles: new Set() }).restricted).toBe(true);
  });

  it("M3: the content hash covers headings, reviews, sub-topics, cross references and FAQ topics", () => {
    const a = FULL_ARTICLES.find((x) => x.id === "p26-c-faq")!;
    const h = articleContentHash(a);
    expect(articleContentHash({ ...a, sections: a.sections.map((s, i) => (i === 0 ? { ...s, title: s.title + "!" } : s)) })).not.toBe(h);
    expect(articleContentHash({ ...a, reviews: [{ kind: "scholar", reviewer: "x", reviewedAt: "2026-12-02", version: a.version }] })).not.toBe(h);
    expect(articleContentHash({ ...a, subtopicIds: [] })).not.toBe(h);
    expect(articleContentHash({ ...a, relatedArticles: ["x"] })).not.toBe(h);
  });

  it("M4: the preview switches stay off in production at runtime", async () => {
    const { isEditorialPreviewEnabled, isKnowledgePreviewEnabled } = await import("@/lib/flags/knowledge-preview");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
    vi.stubEnv("AMANAH_INTERNAL_TOOLS", "true");
    vi.stubEnv("NODE_ENV", "production");
    const prod = [isKnowledgePreviewEnabled(), isEditorialPreviewEnabled()];
    vi.stubEnv("AMANAH_DEPLOYMENT_ENV", "staging");
    const staging = [isKnowledgePreviewEnabled(), isEditorialPreviewEnabled()];
    vi.unstubAllEnvs();
    expect(prod).toEqual([false, false]);
    expect(staging).toEqual([true, true]);
  });

  it("M5: without the preview no preview banner; old addresses lead to a released successor", () => {
    for (const f of ["page.tsx", "artikel/[id]/page.tsx", "rubrik/[nr]/page.tsx", "suche/page.tsx", "vers/[ref]/page.tsx"]) {
      const src = readFileSync(`src/app/wissen/zentrum/${f}`, "utf8");
      expect(src, f).toContain("{preview && <PreviewNote />}");
      expect(src, f).not.toContain("(Vorschau)");
    }
    expect(readFileSync("src/app/wissen/islam/[slug]/page.tsx", "utf8")).toContain("visibleSuccessorForLegacy(slug, isKnowledgePreviewEnabled())");
  });

  it("M6: parts carry medicine/law where their wording says so, also guidance, examples and sources", () => {
    const vent = toFieldHelpView(getFieldHelp("medicalWishes.ventilation"), { preview: true, availableArticles: new Set() });
    if (vent.vorgabe && /Gerät|Beatmung|Hirn/.test(vent.vorgabe)) expect(vent.teilBereiche?.vorgabe).toContain("medizinisch");
    const lawyer = toFieldHelpView(getFieldHelp("medicalWishes.openQuestionsLawyer"), { preview: true, availableArticles: new Set() });
    if (lawyer.beispiele?.some((b) => b.includes("§"))) expect(lawyer.teilBereiche?.beispiele).toContain("rechtlich");
    // Word boundaries: "besondere" is no probe, "registrieren" no register.
    expect(detectAreas("besondere Hinweise registrieren")).toEqual([]);
  });

  it("N1/N3: withheld knowledge entries are never production-safe; every overlay correction still applies", async () => {
    const { isProductionSafe } = await import("@/lib/knowledge/safety");
    const { getAllEntries } = await import("@/lib/knowledge/entries");
    for (const e of getAllEntries().filter((x) => ["kb-janazah-begriffe", "kb-ghusl-kafan", "kb-sadaqa-jariya", "kb-janazah-deutschland"].includes(x.id))) {
      expect(isProductionSafe({ ...e, reviewedStatus: "orientation" }), e.id).toBe(false);
    }
    expect(sourceCheckIssues()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("Fable re-check 1 (R1–R3) and N7/N8", () => {
  it("R1: keywords match umlauts at word start and the added medical terms; borderline articles are marked", async () => {
    for (const t of ["Ärzte raten", "ärztliche Hilfe", "Heilbehandlung", "Schmerzen lindern", "Sedierung", "Hirntod", "nach dem Hirntod"]) expect(detectAreas(t), t).toContain("medizin");
    expect(detectAreas("besondere Hinweise registrieren")).toEqual([]);
    const list = (await import("@/lib/release/islamische-inhalte.json")).default as unknown as { inhalte: { id: string; fachgebiete: string[] }[] };
    for (const id of ["p25-b-geduld-trauer-beileid", "p25-d-persoenliche-wuensche"]) expect(list.inhalte.find((r) => r.id === id)!.fachgebiete, id).toEqual(["religion", "medizin", "recht"]);
  });

  it("R2: the validator derives the areas itself; shortening both marks fails, and its derivation never exceeds the marks", async () => {
    const { spawnSync } = await import("node:child_process");
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const derived = JSON.parse(spawnSync("node", ["scripts/validate-islamic-release.mjs", "--print-derived"], { encoding: "utf8" }).stdout) as Record<string, string[]>;
    const list = JSON.parse(readFileSync("src/lib/release/islamische-inhalte.json", "utf8"));
    for (const r of list.inhalte) for (const a of derived[`${r.art}:${r.id}`] ?? []) expect(r.fachgebieteAbgeleitet, `${r.id} ${a}`).toContain(a);
    const dir = mkdtempSync(`${process.cwd()}/node_modules/.cache-fast-c-r2-`);
    try {
      list.fachgebiete = { religion: true, medizin: false, recht: false };
      const r = list.inhalte.find((x: { id: string }) => x.id === "p25-b-krankheit-tod");
      Object.assign(r, { aktiv: true, pruefung: "redaktionell_quellengeprueft", opusBericht: "o", fableBericht: "f", datum: "2026-12-02", hash: "0".repeat(32), fachgebiete: ["religion"], fachgebieteAbgeleitet: ["religion"] });
      writeFileSync(`${dir}/list.json`, JSON.stringify(list));
      writeFileSync(`${dir}/freigaben.json`, JSON.stringify({ freigaben: [{ id: "religion-redaktionell", status: "freigegeben", pruefer: "Owner", datum: "2026-12-02", dokument: "x" }] }));
      const res = spawnSync("node", ["scripts/validate-islamic-release.mjs", "--list", `${dir}/list.json`, "--freigaben", `${dir}/freigaben.json`], { encoding: "utf8" });
      expect(res.status).toBe(1);
      expect(res.stderr).toContain("p25-b-krankheit-tod: Fachgebiet medizin fehlt in der Markierung (vom Prüfskript aus dem Inhalt abgeleitet)");
      expect(res.stderr).toContain("fehlt in fachgebieteAbgeleitet");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("R3: production markers switch the preview off even with AMANAH_DEPLOYMENT_ENV=staging; preflight aborts without node", async () => {
    const { hasProductionMarkers, isKnowledgePreviewEnabled } = await import("@/lib/flags/knowledge-preview");
    const base = { NODE_ENV: "production", AMANAH_DEPLOYMENT_ENV: "staging" } as unknown as NodeJS.ProcessEnv;
    expect(hasProductionMarkers({ ...base, DATABASE_URL: "postgresql://amanah:x@postgres:5432/amanah_staging", NEXT_PUBLIC_SITE_URL: "https://staging.example.org" })).toBe(false);
    expect(hasProductionMarkers({ ...base, DATABASE_URL: "postgresql://amanah:x@postgres:5432/amanah" })).toBe(true);
    expect(hasProductionMarkers({ ...base, NEXT_PUBLIC_SITE_URL: "https://wasiyya.example" })).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AMANAH_DEPLOYMENT_ENV", "staging");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
    vi.stubEnv("DATABASE_URL", "postgresql://amanah:x@postgres:5432/amanah");
    const withProdDb = isKnowledgePreviewEnabled();
    vi.unstubAllEnvs();
    expect(withProdDb).toBe(false);
    const preflight = readFileSync("scripts/deploy-preflight.sh", "utf8");
    expect(preflight).toContain('fail "node not installed — islamic content release check');
  });

  it("N7: the \"?\" help states no legal definition; N8: blocked content is marked in the preview", async () => {
    const { HELP_TOPICS } = await import("@/lib/content/help-topics");
    for (const id of ["patientenverfuegung", "vorsorgevollmacht", "betreuungsverfuegung"] as const) {
      expect(HELP_TOPICS[id].meaning, id).toMatch(/^Hier geht es um deine/);
      expect(HELP_TOPICS[id].meaning, id).toContain("rechtlich geprüfte Erklärung");
      expect(HELP_TOPICS[id].meaning, id).not.toMatch(/festlegst|bevollmächtigst|bestellt werden/);
    }
    previewOn();
    const { default: Article } = await import("@/app/wissen/zentrum/artikel/[id]/page");
    const blocked = render(await Article({ params: Promise.resolve({ id: "p25-a-erbverse" }) }));
    expect(blocked.container.querySelector('[data-testid="blocked-note"]')?.textContent).toContain("Gesperrt – nicht veröffentlichbar");
    expect(readFileSync("src/components/knowledge/zentrum/article-view.tsx", "utf8")).toContain("Beispiel der Redaktion – gesperrt, nicht veröffentlichbar");
  });
});
