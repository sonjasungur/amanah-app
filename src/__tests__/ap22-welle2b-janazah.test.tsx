/**
 * AP22 Welle 2 Teil B, Punkt 1: Janazah, Ghusl, Kafan, Janazah-Gebet, Frauen (EA-11, EA-12, EA-14).
 * Fixed rules as information, room for wishes as choices, old free texts kept and printed (no data loss).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { serveUnreviewed } from "./unreviewed-fetch";
import { WOMEN_RULES } from "@/lib/vorsorge/rule-texts";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { migrateRawData, normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import { ghuslKafanRows, legacyGhuslKafanEntries, normalizeGhuslKafanStructured, GHUSL_WASHER_LABELS } from "@/lib/vorsorge/ghusl-kafan-wishes";
import {
  janazahStructured,
  legacyJanazahEntries,
  normalizeJanazahStructured,
  PRAYER_PLACE_NOTE,
  WOMEN_LABELS,
} from "@/lib/vorsorge/janazah-wishes";
import { janazahEditorRows } from "@/lib/vorsorge/janazah-summary";
import { normalizePersonRefs, personRefNames } from "@/lib/vorsorge/person-refs";
import { buildJanazah } from "@/lib/documents/model";
import { buildPackage } from "@/lib/vorsorge/emergency-package";
import { getJanazahSections } from "@/lib/modules/janazah-sections";
import { FLOW_STEPS } from "@/lib/vorsorge/flow";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/ghusl-kafan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** A folder as it was before Welle 2 B: only free texts and yes/no answers. */
function legacyFolder(): AmanahOrdnerData {
  const d = fresh();
  d.familyMembers = [
    { id: "p1", name: "Amina", relation: "Schwester" },
    { id: "p2", name: "Yusuf", relation: "Bruder" },
  ];
  d.janazahWishes = {
    ...d.janazahWishes,
    islamicBurialDesired: true,
    noUnnecessaryDelay: true,
    ghusl: "Nach Sunna",
    preferredGhuslPersons: "Schwesternschaft der Moschee",
    genderSpecificWishes: "Nur Frauen",
    kafan: "3 weiße Tücher",
    janazahPrayer: "In der Mevlana Moschee",
    peopleToNotify: "Ahmed, Sarah",
    peopleToInclude: "Alle Kinder",
    preferredMosque: "Mevlana Moschee",
  };
  d.ghuslKafan = { ...d.ghuslKafan, whoMayBePresent: "Meine Schwester", preferredGhuslTeam: "Team Moschee", spouseNote: "Mein Mann darf nicht", dignityBoundaries: "Keine Fotos", familyFarewell: "yes" };
  return d;
}

describe("Migration without data loss", () => {
  it("keeps every old text after loading, normalising twice and importing; no structure is invented", () => {
    const before = legacyFolder();
    const once = migrateRawData(JSON.parse(JSON.stringify(before)));
    const twice = normalizeData(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
    for (const key of ["ghusl", "preferredGhuslPersons", "genderSpecificWishes", "kafan", "janazahPrayer", "peopleToNotify", "peopleToInclude"] as const) {
      expect(twice.janazahWishes[key]).toBe(before.janazahWishes[key]);
    }
    expect(twice.ghuslKafan).toMatchObject({ whoMayBePresent: "Meine Schwester", preferredGhuslTeam: "Team Moschee", spouseNote: "Mein Mann darf nicht", dignityBoundaries: "Keine Fotos" });
    expect(twice.janazahWishes.wishes).toBeUndefined();
    expect(twice.ghuslKafan.wishes).toBeUndefined();
    expect(janazahStructured(twice.janazahWishes).prayerWishes).toEqual([]);
  });

  it("shows every old text once as 'früher eingetragen' (both former Ghusl places, D-20)", () => {
    const d = legacyFolder();
    const ghusl = legacyGhuslKafanEntries(d).map((e) => e.value);
    expect(ghusl).toEqual(["Nach Sunna", "Schwesternschaft der Moschee", "Nur Frauen", "3 weiße Tücher", "Meine Schwester", "Team Moschee", "Mein Mann darf nicht"]);
    // The same text in both places is listed once.
    d.ghuslKafan.preferredGhuslTeam = "Schwesternschaft der Moschee";
    expect(legacyGhuslKafanEntries(d).filter((e) => e.value === "Schwesternschaft der Moschee")).toHaveLength(1);
    expect(legacyJanazahEntries(d.janazahWishes).map((e) => [e.key, e.value])).toEqual([
      ["noUnnecessaryDelay", "Ja"],
      ["janazahPrayer", "In der Mevlana Moschee"],
      ["peopleToNotify", "Ahmed, Sarah"],
      ["peopleToInclude", "Alle Kinder"],
    ]);
  });

  it("normalisation drops unknown values, keeps known ones, and 'none' excludes other prayer wishes", () => {
    const j = normalizeJanazahStructured({ delayPriority: "egal", school: "hanafi", prayerWishes: ["ask_dua", "none", "x"], notifyPeople: [{ id: "p1", name: "Amina" }, { id: "p1", name: "Amina" }, { foo: 1 }], notifyWays: ["personal"], womenParticipation: "ban" })!;
    expect(j).toMatchObject({ delayPriority: "", school: "hanafi", prayerWishes: ["none"], notifyPeople: [{ id: "p1", name: "Amina" }], notifyWays: ["personal"], womenParticipation: "" });
    const g = normalizeGhuslKafanStructured({ washer: "husband", presence: ["team_only", "?"], cloth: "silk", scent: "musk", clothLocation: 7 })!;
    expect(g).toMatchObject({ washer: "husband", presence: ["team_only"], cloth: "", scent: "musk", clothLocation: "" });
    expect(normalizeGhuslKafanStructured("x")).toBeUndefined();
  });

  it("person references keep the name when the contact is gone", () => {
    const refs = normalizePersonRefs([{ id: "p1", name: "Amina" }, { name: "Nachbar Ali" }, { id: "gone", name: "Fatma" }]);
    expect(personRefNames(refs, [{ id: "p1", name: "Amina K.", relation: "" }])).toEqual(["Amina K.", "Nachbar Ali", "Fatma"]);
  });
});

describe("Outputs read new and old", () => {
  it("Janazah document: structured wishes first, old texts as 'früher eingetragen', secrets withheld", () => {
    const d = legacyFolder();
    d.janazahWishes.wishes = { ...janazahStructured(d.janazahWishes), prayerWishes: ["ask_dua"], notifyPeople: [{ id: "p1", name: "Amina" }], womenParticipation: "welcome_prayer_self_decide", delayPriority: "short_wait" };
    d.ghuslKafan.wishes = { ...normalizeGhuslKafanStructured({})!, washer: "same_gender_person", washerPeople: [{ id: "p1", name: "Amina" }], cloth: "own_prepared", clothLocation: "PIN: 4711" };
    const doc = buildJanazah(d);
    const all = JSON.stringify(doc);
    expect(all).toContain("Bestimmte Person(en) gleichen Geschlechts: Amina");
    expect(all).toContain("Bitte meine Familie und Freunde um Duʿāʾ für mich bitten");
    expect(all).toContain(WOMEN_LABELS.welcome_prayer_self_decide);
    expect(all).toContain("Kurz warten");
    for (const old of ["Nach Sunna", "Nur Frauen", "3 weiße Tücher", "Meine Schwester", "Mein Mann darf nicht", "In der Mevlana Moschee", "Ahmed, Sarah", "Alle Kinder"]) expect(all).toContain(old);
    expect(all).toContain("(früher eingetragen)");
    expect(all).toContain(SECRET_WITHHELD);
    expect(all).not.toContain("4711");
    // Next steps name the people to notify from the contacts and the old text.
    expect(all).toContain("Amina · Ahmed, Sarah");
  });

  it("emergency package and preview rows contain the same wishes", () => {
    const d = legacyFolder();
    d.ghuslKafan.wishes = { ...normalizeGhuslKafanStructured({})!, washer: "team", scent: "camphor" };
    const pkg = buildPackage(d, new Set(["janazah"]), new Set());
    const text = JSON.stringify(pkg);
    expect(text).toContain(GHUSL_WASHER_LABELS.team);
    expect(text).toContain("Kampfer");
    expect(text).toContain("Nach Sunna");
    expect(text).toContain("Ahmed, Sarah");
    expect(janazahEditorRows(d, "ghuslKafan").some(([, v]) => v === "Nach Sunna")).toBe(true);
    expect(ghuslKafanRows(d).find(([l]) => l === "Zusätzliche Wünsche zur Würde")?.[1]).toBe("Keine Fotos");
  });
});

describe("Form structure", () => {
  it("the assistant has separate steps for Ghusl/Kafan and prayer, with structured editors", () => {
    const sections = getJanazahSections("de");
    expect(sections.map((s) => s.id)).toEqual(["grunddaten", "benachrichtigung", "ghusl-kafan", "gebet", "beisetzung", "persoenlich"]);
    const keys = sections.flatMap((s) => s.fields.map((f) => f.key));
    for (const gone of ["ghusl", "preferredGhuslPersons", "genderSpecificWishes", "kafan", "janazahPrayer", "noUnnecessaryDelay", "islamicBurialDesired", "peopleToNotify", "peopleToInclude"]) expect(keys).not.toContain(gone);
    expect(sections.find((s) => s.id === "ghusl-kafan")!.editor).toBe("ghuslKafan");
    expect(sections.find((s) => s.id === "gebet")!.editor).toBe("prayer");
    expect(sections.find((s) => s.id === "benachrichtigung")!.editor).toBe("notify");
    // The guided Vorsorge uses the same editors (one place for the data).
    expect(FLOW_STEPS.find((s) => s.id === "ghusl")!.kind).toBe("ghuslKafan");
    expect(FLOW_STEPS.find((s) => s.id === "janazah")!.kind).toBe("janazah");
  });

  it("women: never a general ban; the hint on place and fast burial is fixed", () => {
    // Source check 01.12.2026: reported wording with sources (B1278, M938a, M973b, M974), no own conclusion.
    const text = [...WOMEN_RULES.map((r) => r.text), ...Object.values(WOMEN_LABELS)].join(" ");
    expect(text).toContain("Ṣaḥīḥ al-Buḫārī 1278");
    expect(text).not.toContain("Ein allgemeines Verbot ist nicht belegt");
    expect(text).not.toMatch(/dürfen nicht|ist verboten|verboten ist/i);
    expect(PRAYER_PLACE_NOTE).toBe("Ort und Umstände können abweichen.");
  });
});

describe("Page Ghusl & Kafan", () => {
  it("fixed rules as information, choices where there is room, old texts kept and deletable on purpose", async () => {
    const d = legacyFolder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(true);
    const { default: Page } = await import("@/app/dashboard/ghusl-kafan/page");
    render(<Page />);
    expect((await screen.findByTestId("ghusl-rules")).textContent).toContain("Männer Männer und Frauen Frauen waschen");
    expect(screen.getByTestId("ghusl-rules-review").textContent).toBe("Zur Orientierung, keine Fatwa."); // RC-N6
    expect((await screen.findByTestId("kafan-rules")).textContent).toContain("Ṣaḥīḥ al-Buḫārī 1264");

    act(() => {
      fireEvent.click(screen.getByTestId("ghusl-washer-same_gender_person"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("ghusl-washer-people-member-p1"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("ghusl-presence-trusted_helper"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("ghusl-presence-team_only"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("kafan-scent-camphor"));
    });
    const g = useAmanahStore.getState().ghuslKafan;
    expect(g.wishes).toMatchObject({ washer: "same_gender_person", washerPeople: [{ id: "p1", name: "Amina" }], presence: ["team_only"], scent: "camphor" });
    // Old texts untouched until deleted on purpose.
    expect(g.whoMayBePresent).toBe("Meine Schwester");
    expect(useAmanahStore.getState().janazahWishes.ghusl).toBe("Nach Sunna");

    const legacy = screen.getByTestId("ghusl-legacy-ghuslKafan.whoMayBePresent");
    act(() => {
      fireEvent.click(legacy.querySelector("button")!);
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Löschen" }));
    });
    expect(useAmanahStore.getState().ghuslKafan.whoMayBePresent).toBe("");
    expect(useAmanahStore.getState().janazahWishes.ghusl).toBe("Nach Sunna");
  });
});

describe("Prayer and notification editors", () => {
  it("confirmation instead of yes/no, priority, women, contacts; the place hint is visible", async () => {
    const d = legacyFolder();
    d.janazahWishes.islamicBurialDesired = null;
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(true);
    const { JanazahPrayerEditor, JanazahNotifyEditor } = await import("@/components/vorsorge/janazah-wishes-editors");
    render(
      <>
        <JanazahNotifyEditor />
        <JanazahPrayerEditor />
      </>,
    );
    expect(screen.getByTestId("janazah-prayer-place-note").textContent).toBe(PRAYER_PLACE_NOTE);
    expect((await screen.findByTestId("janazah-women-rules")).textContent).toContain("beteten über ihn (Ṣaḥīḥ Muslim 973b)");
    act(() => {
      fireEvent.click(screen.getByTestId("janazah-islamic-confirmation-input"));
    });
    expect(useAmanahStore.getState().janazahWishes.islamicBurialDesired).toBe(true);
    act(() => {
      fireEvent.click(screen.getByTestId("janazah-notify-people-member-p2"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("janazah-prayer-wishes-ask_dua"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("janazah-prayer-wishes-none"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("janazah-women-family_decides"));
    });
    const w = useAmanahStore.getState().janazahWishes.wishes!;
    expect(w.notifyPeople).toEqual([{ id: "p2", name: "Yusuf" }]);
    expect(w.prayerWishes).toEqual(["none"]);
    expect(w.womenParticipation).toBe("family_decides");
    expect(useAmanahStore.getState().janazahWishes.peopleToNotify).toBe("Ahmed, Sarah");
    expect(screen.getByTestId("janazah-notify-legacy").textContent).toContain("Ahmed, Sarah");
    expect(screen.getByTestId("janazah-prayer-legacy").textContent).toContain("In der Mevlana Moschee");
  });
});

describe("Owner rule: no unreviewed religious statements in production", () => {
  it("without the preview switch the rule boxes are not sent; the choices stay usable", async () => {
    const d = legacyFolder();
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const route = await import("@/app/api/vorsorge/regeln/route");
    expect(await (await route.GET()).json()).toEqual({ preview: false });
    const { default: Page } = await import("@/app/dashboard/ghusl-kafan/page");
    const { container } = render(<Page />);
    expect(await screen.findByTestId("ghusl-rules-restricted")).toBeTruthy();
    expect(screen.queryByTestId("ghusl-rules")).toBeNull();
    expect(container.textContent).not.toContain("Männer Männer und Frauen Frauen waschen");
    act(() => {
      fireEvent.click(screen.getByTestId("ghusl-washer-team"));
    });
    expect(useAmanahStore.getState().ghuslKafan.wishes!.washer).toBe("team");
  });

  it("with the preview switch and the release (RC-M3) the route sends all four rule sets; the switch alone sends nothing", async () => {
    await serveUnreviewed(true);
    const route = await import("@/app/api/vorsorge/regeln/route");
    expect(await (await route.GET()).json()).toEqual({ preview: false });
    const { regelnAntwort } = await import("@/lib/release/b-inhalte");
    const { bFreigabe } = await import("./helpers/b-freigabe");
    const body = regelnAntwort(bFreigabe(true)) as { preview: true; rules: Record<string, unknown[]> };
    expect(body.preview).toBe(true);
    expect(Object.keys(body.rules)).toEqual(["ghusl", "kafan", "prayer", "women"]);
  });
});

describe("Opus source check 01.12.2026 (KORREKTURLISTE, fast/b)", () => {
  it("no religious classification without source in ungated form texts", async () => {
    const { t } = await import("@/lib/i18n/translations");
    const { PREPARATION_STEPS } = await import("@/lib/testament/steps");
    for (const loc of ["de", "en"] as const) {
      expect(t(loc, "janazah.field.fullName.help")).not.toMatch(/schlicht|simple grave|Islam/);
      expect(t(loc, "janazah.section.gebet.desc")).not.toMatch(/findet statt|takes place/);
    }
    expect(PRAYER_PLACE_NOTE).not.toMatch(/Vorrang/);
    const help = PREPARATION_STEPS.map((s) => s.help ?? "").join(" ");
    expect(help).not.toContain("Ein ungeborenes Kind kann erben");
    expect(help).not.toContain("behandeln solche Kinder unterschiedlich");
  });

  it("rule texts: every 'belegt' statement names a source; deferred ones are marked and only in the preview", async () => {
    const rules = await import("@/lib/vorsorge/rule-texts");
    const all = [...Object.values(rules.RULE_SETS).flat(), ...Object.values(rules.OPTION_NOTES), rules.PRAYER_PLACE_SOURCE];
    const deferred = all.filter((r) => r.status === "zurueckgestellt").map((r) => r.id).sort();
    // Quellenprüfung v3: the deferred statements have sourced wordings; GHUSL_RULES.2 waits for Fable,
    // OPTION_NOTES.presenceSpouse is removed (ENTFERNEN).
    expect(deferred).toEqual(["form:rule-texts:GHUSL_RULES.2"]);
    expect(all.some((r) => r.id === "form:rule-texts:OPTION_NOTES.presenceSpouse")).toBe(false);
    const corrected = ["GHUSL_RULES.1", "KAFAN_RULES.2", "PRAYER_RULES.1", "PRAYER_RULES.3", "WOMEN_RULES.1", "WOMEN_RULES.2", "OPTION_NOTES.scentCamphor", "OPTION_NOTES.notify"];
    for (const id of corrected) expect(all.find((r) => r.id === `form:rule-texts:${id}`)!.text, id).toMatch(/Ṣaḥīḥ (al-Buḫārī|Muslim) \d/);
    await serveUnreviewed(false);
    const route = await import("@/app/api/vorsorge/regeln/route");
    expect(await (await route.GET()).json()).toEqual({ preview: false });
  });

  it("preview: deferred statements are marked", async () => {
    useAmanahStore.setState({ ...legacyFolder(), saveStatus: "idle" });
    await serveUnreviewed(true);
    const { GhuslKafanEditor } = await import("@/components/vorsorge/ghusl-kafan-editor");
    render(<GhuslKafanEditor />);
    await screen.findByTestId("ghusl-rules");
    expect(screen.getAllByTestId("rule-deferred").length).toBeGreaterThan(0);
  });
});
