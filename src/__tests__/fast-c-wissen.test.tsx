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
import { allFieldHelpEntries, allResearchFieldHelp, getFieldHelp, parseFieldHelpFile, toFieldHelpView } from "@/lib/help/registry";
import { ALL_FIELD_HELP_IDS, HELP_FIELD_IDS, HELP_FIELD_INFO, isFieldHelpId } from "@/lib/help/types";
import { knowledgeArticleIdFor, knowledgeLinkFor, TOPIC_ARTICLES } from "@/lib/knowledge/context-links";
import { getCentreArticle } from "@/modules/islamic-knowledge/full-articles/rubrics";
import { FULL_ARTICLES, ENTRY_ARTICLE } from "@/modules/islamic-knowledge/full-articles";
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

  it("every entry has term, decision, review status 'ungeprueft' and its origin; the parts come from the files unchanged", () => {
    for (const e of allResearchFieldHelp()) {
      expect(e.begriff, e.id).toBeTruthy();
      expect(e.entscheidung, e.id).toBeTruthy();
      expect(e.pruefstatus, e.id).toBe("ungeprueft");
      expect(e.herkunft, e.id).toMatch(/^recherche\/hilfetexte-(janazah|krankheit)\.json$/);
      for (const q of e.quellen) if (q.href) expect(q.href, e.id).toMatch(/^https:\/\//);
    }
    const ghusl = getFieldHelp("janazah.ghusl");
    const raw = janazahResearch.felder["janazah.ghusl"].hilfebaustein!;
    expect(ghusl).toMatchObject({ begriff: raw.begriff, vorgabe: raw.islamischeVorgabe, auffassungen: raw.auffassungen, spielraum: raw.spielraum, entscheidung: raw.wasDuEntscheidest, fachauskunft: raw.fachauskunft });
    expect(ghusl.quellen[0]).toMatchObject({ text: raw.quellen[0].stelle, href: raw.quellen[0].link, art: raw.quellen[0].art });
    const vent = getFieldHelp("medicalWishes.ventilation");
    const rawVent = krankheitResearch.felder.find((f) => f.id === "medicalWishes.ventilation")!;
    expect(vent).toMatchObject({ begriff: rawVent.begriff, vorgabe: rawVent.islamischeGrundlagen, hinweis: rawVent.hinweis, beispiele: rawVent.beispiele });
    // Janazah texts all carry Islamic guidance and sources.
    for (const id of JANAZAH_WITH_BLOCK) {
      expect(getFieldHelp(id as (typeof HELP_FIELD_IDS)[number]).vorgabe, id).toBeTruthy();
      expect(getFieldHelp(id as (typeof HELP_FIELD_IDS)[number]).quellen.length, id).toBeGreaterThan(0);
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
    for (const e of allResearchFieldHelp()) expect(src, e.id).not.toContain(e.begriff.slice(0, 40));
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
    await waitFor(() => expect(screen.getByTestId("field-help-restricted").textContent).toContain("erscheint hier nach der fachlichen Prüfung"));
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
describe("R3 corrections (Korrekturliste Wissenszentrum, 01.12.2026)", () => {
  const a = (id: string) => getCentreArticle(id)!;
  const para = (id: string, key: string, i: number) => a(id).sections.find((s) => s.key === key)!.paragraphs[i].text;

  it("raises the version of every corrected article; all stay unreviewed drafts", () => {
    const corrected = {
      "p27-f-fatwas": 4,
      "p27-c-bestattungswuensche": 4,
      "p27-a-gesetzliche-erbfolge": 4,
      "p27-b-quran-tod": 4,
      "p25-a-wasiyya": 4,
      "p25-e-testament-form-international": 4,
      "p25-a-missverstaendnisse-rechtsschulen": 3,
      "p25-a-schulden": 3,
      "p25-c-vorbereitung": 3,
      "p25-d-persoenliche-wuensche": 3,
      "p25-d-verantwortung-kinder": 3,
    };
    for (const [id, v] of Object.entries(corrected)) expect({ id, v: a(id).version, status: a(id).status, reviews: a(id).reviews }).toEqual({ id, v, status: "DRAFT", reviews: [] });
  });

  it("states no school difference as consensus and gives fatwas as the view of their authors (Nr. 1, 2, 6, 7, 12, 20, 22)", () => {
    const intro = para("p27-f-fatwas", "einleitung", 0);
    expect(intro).not.toMatch(/stimmen sie überein|einhellig/);
    expect(intro).toContain("nach mālikitischer Lehre nur, wenn sie angeordnet wurde");
    expect(intro).toContain("eine Minderheit sieht darin nur eine Schenkung");
    expect(para("p27-f-fatwas", "beispiel", 0)).toContain("§ 1975 BGB");
    expect(para("p27-f-fatwas", "beispiel", 0)).not.toContain("stimmen Fatwas und deutsches Recht überein");
    expect(para("p27-f-fatwas", "fatwa", 6)).not.toContain("einhellig");
    expect(para("p27-c-bestattungswuensche", "auffassungen", 0)).toContain("hanafitische Auffassung");
    expect(para("p25-a-missverstaendnisse-rechtsschulen", "thema", 2)).toContain("Minderheit hält es auch dann für nichtig");
    expect(para("p25-a-schulden", "praxis", 2)).toContain("islamisch geboten");
    expect(para("p25-d-persoenliche-wuensche", "auffassungen", 1)).not.toContain("einer Pflicht wie der zügigen Bestattung");
    expect(a("p25-c-vorbereitung").summary).not.toContain("zügiges Handeln empfohlen ist");
    expect(a("p25-d-persoenliche-wuensche").openQuestions.some((q) => q.question.startsWith("R3 Nr. 22"))).toBe(true);
  });

  it("source rule: Abū Dāwūd with grading and grader, at-Tirmiḏī only marked as supplementary (Nr. 4, 9, 10, 11, 23)", () => {
    for (const art of FULL_ARTICLES) {
      for (const h of art.sources.hadith) {
        if (h.collection === "abudawud") expect(h.grading?.length, `${art.id} ${h.ref}`).toBeGreaterThan(0);
        if (h.collection === "tirmidhi") {
          const citing = art.sections.flatMap((s) => s.paragraphs).filter((p) => p.kind === "hadith" && p.refs?.includes(h.ref));
          for (const p of citing) expect(p.text, `${art.id} ${h.ref}`).toContain("ergänzend angeführt, außerhalb der Quellenstrategie");
        }
      }
    }
    expect(para("p25-a-wasiyya", "einleitung", 1)).toContain("al-Albānī: ḥasan ṣaḥīḥ");
    // 2121 is the ʿAmr ibn Ḫāriǧa narration (R2-020's 2120 is the Abū Umāma parallel): number kept, question recorded.
    expect(a("p25-a-wasiyya").sources.hadith.find((h) => h.ref === "TI2121")?.narrator).toBe("ʿAmr ibn Ḫāriǧa");
    expect(a("p25-a-wasiyya").openQuestions.some((q) => q.question.startsWith("R3 Nr. 11"))).toBe(true);
  });

  it("ʿawl as majority view and § 1371 Abs. 2 / § 1930 BGB in p27-a-gesetzliche-erbfolge (Nr. 16, 19)", () => {
    expect(para("p27-a-gesetzliche-erbfolge", "auffassungen", 2)).toContain("nach der Mehrheit der Gelehrten alle Anteile verhältnismäßig gekürzt");
    expect(para("p27-a-gesetzliche-erbfolge", "recht", 6)).toContain("§ 1371 Abs. 2 BGB");
    expect(para("p27-a-gesetzliche-erbfolge", "recht", 6)).toContain("§ 1930 BGB");
  });

  it("the hadith card marks at-Tirmiḏī as supplementary and names the source of the gradings", async () => {
    const { HadithCard } = await import("@/components/knowledge/zentrum/article-view");
    const h = a("p27-b-quran-tod").sources.hadith.find((x) => x.collection === "tirmidhi")!;
    const { container } = render(<HadithCard h={h} />);
    expect(container.querySelector('[data-testid="hadith-supplementary"]')?.textContent).toContain("ergänzend");
    expect(container.querySelector('[data-testid="hadith-meta"]')?.textContent).toContain("al-Albānī: ḥasan ṣaḥīḥ");
    expect(container.querySelector('[data-testid="hadith-meta"]')?.textContent).toContain("nicht gegen eine Druckausgabe geprüft");
  });
});
