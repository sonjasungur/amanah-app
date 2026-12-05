/**
 * Owner order 01.12.2026 / Fable review Strang B (sections 1–9): the single secret check, protected
 * fields saved on leaving, server refusal, and one cleaning step before every output.
 * All test data is synthetic (public test IBANs and test card numbers). Test names and assertion
 * messages never contain the values.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PATCH as rawPATCH, PUT as rawPUT, GET as amanahGET } from "@/app/api/amanah/route";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { resetRateLimits } from "@/lib/ai/rate-limit";
import { clearOutbox } from "@/lib/server/mailer";
import { getServerRepository, resetServerRepository } from "@/lib/server/repository";
import { newSecretFindings } from "@/lib/server/secret-write-check";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { detectSecrets, hasSicher, looksSecret, printSafe, removeSicher, SECRET_WITHHELD } from "@/lib/validation/secret-guard";
import { findSecretLike, isSecretLike } from "@/lib/validation/secret-like";
import { inventorySecrets } from "@/lib/validation/secret-inventory";
import { PROTECTED_SECTIONS } from "@/lib/validation/protected-sections";
import { applyConfirmedUpdates } from "@/lib/guided-flow/apply-confirmed-updates";
import { DOCUMENTS } from "@/lib/documents/model";
import { buildPackage, PACKAGE_ITEMS } from "@/lib/vorsorge/emergency-package";
import { buildReadableEmergencyMarkdown } from "@/lib/export/readable-emergency-export";
import { buildFamilyLetterTemplate } from "@/lib/export/family-letter-template";
import { createEmergencyExportBundle } from "@/lib/domain/schema";
import { janazahEditorRows } from "@/lib/vorsorge/janazah-summary";
import { sanitizeForOutput } from "@/lib/vorsorge/output-sanitize";
import { deriveBurialDecision } from "@/lib/vorsorge/burial-decision";
import { estateTextFindings, estateBlocked } from "@/lib/vorsorge/estate";
import { browserRequest, registerVerified } from "./session-helpers";
import { serveUnreviewed } from "./unreviewed-fetch";
import { afterReading } from "./folder-helpers";

const amanahPATCH = afterReading(rawPATCH);
const amanahPUT = afterReading(rawPUT);

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/ghusl-kafan", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
/** Never put the value into a failure message. */
const klassen = (t: string) => detectSecrets(t).map((h) => `${h.klasse}:${h.art}`);

// Synthetic values.
const IBAN_DE = "DE89 3704 0044 0532 0130 00";
const IBAN_TR = "TR33 0006 1005 1978 6457 8413 26";
const IBAN_EG = "EG38 0019 0005 0000 0000 2631 8000 2";
const IBAN_MA = "MA64 0115 1900 0001 2050 0053 4921";
const CARD_A = "4000 0566 5566 5556";
const CARD_B = "5500 0000 0000 0004";
const PIN = "Tresor PIN 4711";

describe("Detection: sicher (R3, N20, owner list)", () => {
  it.each([
    [IBAN_DE, "iban"],
    [IBAN_TR, "iban"],
    [IBAN_EG, "iban"],
    [IBAN_MA, "iban"],
    [IBAN_DE.replace(/ /g, "."), "iban"],
    [IBAN_DE.replace(/ /g, "/"), "iban"],
    [IBAN_DE.replace(/ /g, "_"), "iban"],
    [IBAN_DE.replace(/ /g, " "), "iban"],
    [CARD_A, "karte"],
    [CARD_B, "karte"],
    ["4111.1111.1111.1111", "karte"],
    ["4111-1111-1111-1111", "karte"],
    ["PIN 47 11", "pin"],
    ["PIN 4.711", "pin"],
    [PIN, "pin"],
    ["Tresor-PIN 4711", "pin"],
    ["WLAN-Passwort: abc123", "passwort"],
    ["TAN: 123456", "tan"],
    ["Passwort: Xy7!abc9", "passwort"],
    ["Passwort Sonne123", "passwort"],
    ["Kennwort = geheim", "passwort"],
    ["Zugangscode 8a7b6c", "zugangscode"],
    ["Recovery-Code: abcd-1234", "wiederherstellungscode"],
    ["Wiederherstellungscode 99-88-77", "wiederherstellungscode"],
    ["abandon ability able about above absent absorb abstract absurd abuse access accident", "wiederherstellungscode"],
  ])("case %# is sicher", (text, art) => {
    expect(klassen(text)).toContain(`sicher:${art}`);
  });
});

describe("Detection: verdacht, never harmless (owner list)", () => {
  it.each([
    ["DE89 3704 0044 0532 0130 01", "iban"], // wrong check sum
    ["DE89 3704 0044 05", "iban"], // beginning
    ["4111 1111 1111 1112", "karte"], // card form, wrong Luhn
    ["Tresor-Code ist 887766", "pin"],
  ])("case %# is verdacht", (text, art) => {
    expect(klassen(text)).toEqual([`verdacht:${art}`]);
    expect(hasSicher(text)).toBe(false);
    // Fable S6: only the suspicious part is replaced in print.
    expect(printSafe(text)?.includes("[nicht ausgegeben]"), "part withheld").toBe(true);
  });
});

describe("Detection: never sicher (R5 false alarms and more)", () => {
  it.each([
    "Kinder geboren 2010 2012 2015",
    "Spenden 1000 2000 5000 Euro",
    "Zip-Code 50667",
    "QR-Code 123 auf dem Ordner",
    "Pin 300 Euro an die Tafel",
    "AZ12 3456 beim Amtsgericht",
    "ISBN 978 3 16 148410 0",
    "Tel 221 1234567 89",
    "+49 170 12345678",
    "Büro 0711 4111 1111 1111",
    "0711 1234567",
    "PLZ 70173 Stuttgart",
    "am 12.03.2024 um 14:30",
    "Az. 12 O 345/24",
    "Sure 2:180 und 36:1–83",
    "Passwort: im Passwort-Manager",
    "Spinat und Pinnwand",
    "Rechnung 2024-0001-77",
    "password_manager",
    "Hinweise im Passwort-Manager",
    "Master-Passwort im Banksafe, Schließfach 42",
  ])("harmless case %# raises nothing", (text) => {
    expect(detectSecrets(text).length).toBe(0);
  });
});

describe("One rule set (R3): the adapter is never weaker", () => {
  it("secret-like.ts reports every hit of the central check", () => {
    for (const t of [IBAN_DE, IBAN_TR, CARD_A, PIN, "Tresor-Code ist 887766"]) expect(isSecretLike(t)).toBe(true);
    expect(findSecretLike("Vertrag 12345678", { maxDigitsInRow: 4 }).map((f) => f.kind)).toEqual(["long_number"]);
  });
  it("hits carry class, kind and position, never the value", () => {
    const [hit] = detectSecrets(`Konto ${IBAN_DE} bitte`);
    expect(Object.keys(hit).sort()).toEqual(["art", "ende", "klasse", "start"]);
    expect(JSON.stringify(detectSecrets(PIN)).includes("4711")).toBe(false);
  });
  it("'[entfernt]' replaces only the sicher part", () => {
    expect(removeSicher(`Liebe Familie. ${PIN}`)).toBe("Liebe Familie. Tresor [entfernt]");
  });
});

describe("Protected field (R5, N19, owner UX)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function editor(initial: Partial<AmanahOrdnerData["ghuslKafan"]> = {}) {
    const d = fresh();
    d.ghuslKafan = { ...d.ghuslKafan, ...initial };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    await serveUnreviewed(false);
    const { GhuslKafanEditor } = await import("@/components/vorsorge/ghusl-kafan-editor");
    render(<GhuslKafanEditor />);
    return screen.getByTestId("ghusl-kafan-notes") as HTMLTextAreaElement;
  }
  function typeChars(el: HTMLElement, text: string) {
    act(() => {
      fireEvent.focus(el);
    });
    for (let i = 1; i <= text.length; i++) {
      act(() => {
        fireEvent.change(el, { target: { value: text.slice(0, i) } });
      });
      // Nothing is saved while typing (no autosave per key).
      expect(useAmanahStore.getState().ghuslKafan.notes).toBe(initialNotes);
    }
  }
  let initialNotes = "";

  it("nothing is saved while typing; on leaving, a sicher change is refused, the text stays and is marked", async () => {
    initialNotes = "Bitte ruhig";
    const field = await editor({ notes: initialNotes });
    typeChars(field, `Liebe Familie, bitte seid geduldig. ${PIN}`);
    act(() => {
      fireEvent.blur(field);
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Bitte ruhig");
    expect(field.value.endsWith("4711")).toBe(true);
    expect(screen.getByTestId("guarded-text-blocked").textContent).toContain("Nicht gespeichert");
    expect(screen.getByTestId("guarded-text-mark").textContent).toContain("[PIN]");
    // Saving without the marked part keeps the harmless rest.
    act(() => {
      fireEvent.click(screen.getByTestId("guarded-text-save-without"));
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Liebe Familie, bitte seid geduldig. Tresor [entfernt]");
  });

  it("a harmless text is saved on leaving; a suspicious one is saved with a note", async () => {
    initialNotes = "";
    const field = await editor();
    typeChars(field, "Bitte Imam Yusuf, Tel 0711 1234567");
    act(() => {
      fireEvent.blur(field);
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Bitte Imam Yusuf, Tel 0711 1234567");
    act(() => {
      fireEvent.change(field, { target: { value: "Tresor-Code ist 887766" } });
      fireEvent.blur(field);
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe("Tresor-Code ist 887766");
    expect(screen.getByTestId("guarded-text-error").textContent).toContain("nicht gedruckt");
  });

  it("an old stored value is not refused and is shown marked; nothing is in localStorage while refused", async () => {
    initialNotes = PIN;
    const field = await editor({ notes: PIN });
    expect(field.value).toBe(PIN);
    expect(screen.getByTestId("guarded-text-mark")).toBeTruthy();
    act(() => {
      fireEvent.change(field, { target: { value: `${PIN} und noch PIN 9999` } });
      fireEvent.blur(field);
    });
    expect(useAmanahStore.getState().ghuslKafan.notes).toBe(PIN);
    expect(JSON.stringify({ ...localStorage }).includes("9999")).toBe(false);
  });
});

describe("Server refuses new sicher texts (owner order 2)", () => {
  const BASE = "http://localhost";
  beforeEach(() => {
    resetRateLimits();
    resetServerRepository();
    clearOutbox();
    globalThis.__amanahMemoryStore = undefined;
    delete process.env.AMANAH_SERVER_STORAGE;
    delete process.env.DATABASE_URL;
  });
  const write = (method: "PUT" | "PATCH", body: unknown, cookie: string) =>
    (method === "PUT" ? amanahPUT : amanahPATCH)(browserRequest(`${BASE}/api/amanah`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, cookie));

  it.each(PROTECTED_SECTIONS.map((s) => [s]))("section %s: whole form (PUT) and autosave (PATCH) are refused with path and kind, never the value", async (section) => {
    const cookie = await registerVerified(BASE, `secret-${crypto.randomUUID()}@test.invalid`, "testpass1");
    const d = normalizeData({});
    const payload = { ...d, [section]: Array.isArray(d[section]) ? [{ id: "x1", type: "other", description: `Konto ${IBAN_TR}`, person: "", priority: "low", locationHint: "" }] : { ...(d[section] as object), notes: `Konto ${IBAN_TR}` } } as AmanahOrdnerData;
    for (const method of ["PUT", "PATCH"] as const) {
      const res = await write(method, method === "PUT" ? payload : { [section]: payload[section] }, cookie);
      expect(res.status).toBe(422);
      const body = await res.json();
      expect(body.code).toBe("secret_detected");
      expect(body.findings[0]).toMatchObject({ art: "iban" });
      expect(String(body.findings[0].path).startsWith(section)).toBe(true);
      expect(JSON.stringify(body).includes("0006")).toBe(false);
    }
  });

  it("old stored texts are not refused (no data loss); a harmless change saves", async () => {
    const email = `secret-${crypto.randomUUID()}@test.invalid`;
    const cookie = await registerVerified(BASE, email, "testpass1");
    const user = (await getServerRepository().findUserByEmail(email))!;
    const old = normalizeData({ ghuslKafan: { ...fresh().ghuslKafan, notes: PIN } });
    await getServerRepository().saveAmanahData(user.id, old);
    const res = await write("PUT", { ...old, ghuslKafan: { ...old.ghuslKafan, dignityBoundaries: "keine Fotos" } }, cookie);
    expect(res.status).toBe(200);
    const stored = (await (await amanahGET(browserRequest(`${BASE}/api/amanah`, {}, cookie))).json()).data as AmanahOrdnerData;
    expect(stored.ghuslKafan.notes).toBe(PIN);
    expect(stored.ghuslKafan.dignityBoundaries).toBe("keine Fotos");
  });

  it("the demo folder (enum values like password_manager) is not refused", async () => {
    const { demoAmanahData } = await import("@/lib/domain/demo-data");
    expect(newSecretFindings(demoAmanahData, null)).toEqual([]);
  });

  it("verdacht is not refused; only sicher", () => {
    expect(newSecretFindings({ janazahWishes: { ...fresh().janazahWishes, additionalContacts: "Tresor-Code ist 887766" } }, null)).toEqual([]);
    expect(newSecretFindings({ janazahWishes: { ...fresh().janazahWishes, additionalContacts: CARD_A } }, null)).toEqual([{ path: "janazahWishes.additionalContacts", art: "karte" }]);
  });

  it("the filling assistant does not take a sicher value", () => {
    const r = applyConfirmedUpdates(fresh(), [{ fieldPath: "janazahWishes.preferredFuneralDirector", label: "", value: `Bestatter ${PIN}`, confidence: "high", moduleId: "janazah" }]);
    expect(r.data.janazahWishes.preferredFuneralDirector).toBe("");
    expect(r.rejected.length).toBe(1);
  });
});

describe("R4: one cleaning step before every output; save → load → every output", () => {
  function everyFieldOld(): AmanahOrdnerData {
    const d = fresh();
    const j = d.janazahWishes;
    for (const k of Object.keys(j) as (keyof typeof j)[]) if (typeof j[k] === "string" && k !== "birthDate" && k !== "repatriation") (j as unknown as Record<string, unknown>)[k] = `Hinweis ${PIN}`;
    j.repatriation = "yes";
    j.burial = { ...deriveBurialDecision(d), first: { kind: "repatriation", country: "other", countryOther: PIN }, notes: PIN, firstConfirmed: true };
    j.wishes = { version: 1, delayPriority: "", school: "", prayerWishes: ["leader"], prayerLeader: PIN, notifyPeople: [{ name: PIN }], notifyGroups: [], notifyWays: [], includePeople: [], womenParticipation: "" };
    for (const k of Object.keys(d.ghuslKafan) as (keyof typeof d.ghuslKafan)[]) if (typeof d.ghuslKafan[k] === "string" && k !== "familyFarewell") (d.ghuslKafan as unknown as Record<string, unknown>)[k] = PIN;
    for (const k of Object.keys(d.burialPreference) as (keyof typeof d.burialPreference)[]) if (typeof d.burialPreference[k] === "string") (d.burialPreference as unknown as Record<string, unknown>)[k] = PIN;
    d.debtsAmanah = [{ id: "d1", type: "debt_owed", description: PIN, person: PIN, priority: "high", locationHint: PIN, note: PIN }];
    d.assets = [{ id: "a1", type: "bank", description: PIN, locationHint: PIN, contactName: PIN }];
    d.sadaqaJariya = { ...d.sadaqaJariya, personToVerify: PIN, monthlyAmount: PIN };
    d.barzakhPlan = { ...d.barzakhPlan, familyFirstCheck: PIN, importantDebtsAmanah: PIN };
    d.familyMessage = { ...d.familyMessage, familyLetter: `Liebe Familie, ${PIN}` };
    d.emergencyCard = { ...d.emergencyCard, name: "Fatima Test" };
    return d;
  }

  it("no output contains the value (all documents, package, readable and JSON emergency export, letter draft, preview rows)", () => {
    // Save → load (normalisation) first, then every output.
    const d = normalizeData(JSON.parse(JSON.stringify(everyFieldOld())));
    d.janazahWishes.wishes = { ...d.janazahWishes.wishes!, includeEstateInPrint: true };
    const outputs: Record<string, string> = {};
    for (const doc of DOCUMENTS) outputs[doc.id] = JSON.stringify(doc.build(d, { includeHealth: true }));
    const all = new Set(PACKAGE_ITEMS.map((i) => i.id));
    outputs.package = JSON.stringify(buildPackage(d, all, all));
    outputs.readable = buildReadableEmergencyMarkdown(d);
    outputs.emergencyJson = JSON.stringify(createEmergencyExportBundle(d));
    outputs.letterDraft = buildFamilyLetterTemplate(d);
    const clean = sanitizeForOutput(d);
    outputs.preview = JSON.stringify((["notify", "ghuslKafan", "prayer", "burial", "personal"] as const).map((e) => janazahEditorRows(clean, e)));
    for (const [name, text] of Object.entries(outputs)) expect(text.includes("4711"), `output ${name} holds the value`).toBe(false);
    expect(outputs.janazah.includes(SECRET_WITHHELD)).toBe(true);
    // Stored data is not changed by any output.
    expect(d.ghuslKafan.notes).toBe(PIN);
  });

  it("the full account export stays complete (the person's own data copy, Art. 15/20)", async () => {
    const { createExportBundle } = await import("@/lib/domain/schema");
    expect(JSON.stringify(createExportBundle(everyFieldOld())).includes("4711")).toBe(true);
  });
});

describe("N21: asset and debt forms use the same check as print", () => {
  it("sicher blocks, verdacht only warns", () => {
    expect(estateBlocked(estateTextFindings({ description: `Konto ${IBAN_MA}` }))).toBe(true);
    const warn = estateTextFindings({ description: "Tresor-Code ist 887766" });
    expect(estateBlocked(warn)).toBe(false);
    expect(warn.description[0].level).toBe("warn");
    expect(looksSecret("Tresor-Code ist 887766")).toBe(true);
  });
});

describe("Dry run of a later clean-up (owner order 5)", () => {
  it("counts per generalised field and kind, without values or user ids", () => {
    const r = inventorySecrets([everyFieldOldMini(), normalizeData({})] as unknown as Record<string, unknown>[], (t) => detectSecrets(t), [...PROTECTED_SECTIONS, "familyMessage"]);
    expect(r.folders).toBe(2);
    expect(r.affected).toBe(1);
    expect(r.fields["debtsAmanah[].description"]).toEqual({ "sicher:pin": 1 });
    expect(JSON.stringify(r).includes("4711")).toBe(false);
  });
});

function everyFieldOldMini(): AmanahOrdnerData {
  const d = fresh();
  d.debtsAmanah = [{ id: "d1", type: "debt_owed", description: PIN, person: "", priority: "high" }];
  return d;
}
