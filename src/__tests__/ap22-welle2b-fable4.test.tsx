/**
 * Fable review 4 (PRUEFUNG-FABLE-STRANG-B.md, section 10): S1 runtime, S2 regressions, S5 gaps,
 * S6 false alarms. All test data is synthetic (test card numbers, IBANs with computed check digits).
 * Test names and assertion messages never contain the values.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as rawPATCH, PUT as rawPUT, GET as amanahGET } from "@/app/api/amanah/route";
import { defaultAmanahData } from "@/lib/domain/defaults";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { resetRateLimits } from "@/lib/ai/rate-limit";
import { clearOutbox } from "@/lib/server/mailer";
import { resetServerRepository } from "@/lib/server/repository";
import { checkSecretWrite, MAX_TEXT_CHARS, newSecretFindings } from "@/lib/server/secret-write-check";
import { sanitizeForOutput } from "@/lib/vorsorge/output-sanitize";
import { buildExtractContext, buildFamilyMessageContext } from "@/lib/ai/context";
import { DOCUMENTS } from "@/lib/documents/model";
import { buildPackage, PACKAGE_ITEMS } from "@/lib/vorsorge/emergency-package";
import { buildReadableEmergencyMarkdown } from "@/lib/export/readable-emergency-export";
import { createEmergencyExportBundle } from "@/lib/domain/schema";
import { SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";
import { browserRequest, registerVerified } from "./session-helpers";
import { detectSecrets, hasSicher, looksSecret, normalizeForCheck, PART_WITHHELD, printSafe, SECRET_WITHHELD } from "@/lib/validation/secret-guard";
import { secretFindings as oldFindings } from "./fixtures/secret-rules-5ab975f/secret-guard";
import { afterReading } from "./folder-helpers";

const amanahPATCH = afterReading(rawPATCH);
const amanahPUT = afterReading(rawPUT);

const klassen = (t: string) => detectSecrets(t).map((h) => `${h.klasse}:${h.art}`);

/** A synthetic IBAN with correct check digits for a country and an account part. */
function iban(country: string, bban: string): string {
  const numeric = (bban + country + "00").replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let r = 0;
  for (const d of numeric) r = (r * 10 + Number(d)) % 97;
  const check = String(98 - r).padStart(2, "0");
  return `${country}${check}${bban}`.replace(/(.{4})/g, "$1 ").trim();
}

describe("S1: the check runs in linear time", () => {
  const MB = 1_000_000;
  const fill = (s: string) => s.repeat(Math.ceil(MB / s.length)).slice(0, MB);
  it.each([
    ["keyword without space", fill("pin:")],
    ["keyword with digits", fill("PIN 4711 ")],
    ["password keyword", fill("passwort: ")],
    ["generic code", fill("Code 123 ")],
    ["one long digit run", fill("1")],
    ["digits with spaces", fill("1 ")],
    ["digits with dashes", fill("1-")],
    ["digits with commas", fill(",1")],
    ["many separators", fill(" -.,/")],
    ["card numbers", fill("4111 1111 1111 1111 ")],
    ["IBAN beginnings", fill("DE89 3704 ")],
    ["letters and digits", fill("x1")],
    ["two letters two digits", fill("AB12")],
    ["Arabic keyword", fill("كلمة السر ")],
    ["Arabic-Indic digits", fill("٤١١١ ")],
  ])("1 MB worst case: %s under one second", (_name, text) => {
    const t0 = performance.now();
    detectSecrets(text);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("normalisation keeps the length, so positions stay valid", () => {
    const t = "Karte ٤١١١ ١١١١ ١١١١ ١١١١ und ＰＩＮ ４７１１";
    expect(normalizeForCheck(t).length).toBe(t.length);
    const hits = detectSecrets(t);
    expect(hits.map((h) => `${h.klasse}:${h.art}`)).toEqual(["sicher:karte", "sicher:pin"]);
    expect(t.slice(hits[0].start, hits[0].ende).startsWith("٤")).toBe(true);
  });
});

describe("S2: exemptions only as whole words; a valid check sum is never fully exempt", () => {
  it.each([
    ["Zahlungsmittel: 4111 1111 1111 1111", "sicher:karte"],
    ["Hotel 4111 1111 1111 1111", "sicher:karte"],
    ["4111 1111 1111 1111 Eurocard", "sicher:karte"],
    ["Kombination 123456", "verdacht:pin"],
    ["Zahlenschloss 1234", "verdacht:pin"],
  ])("Fable example %# is recognised again", (text, expected) => {
    expect(klassen(text)).toEqual([expected]);
  });

  it.each(["Ref 4111 1111 1111 1111", "Kreditkarte Tel 4111 1111 1111 1111", "Kundennummer 4000 0566 5566 5556", "4111 1111 1111 1111 Euro"])(
    "reference, phone or amount context %#: at least verdacht",
    (text) => {
      expect(klassen(text)).toEqual(["verdacht:karte"]);
    },
  );

  it("regression: everything the rule set of 5ab975f recognised is still recognised", () => {
    const prefixes = ["", "Karte ", "Hotel ", "Zahlungsmittel: ", "Notiz: ", "Konto ", "liegt im Tresor, ", "Bank: ", "Meine ", "Visa "];
    const values = [
      "4111 1111 1111 1111", "4000 0566 5566 5556", "5500 0000 0000 0004", "3782 822463 10005", "4111111111111111", "4111-1111-1111-1111", "4111.1111.1111.1111",
      "DE89 3704 0044 0532 0130 00", "DE89370400440532013000", "TR33 0006 1005 1978 6457 8413 26", "EG38 0019 0005 0000 0000 2631 8000 2",
      "MA64 0115 1900 0001 2050 0053 4921", "DE89 3704 0044 05", "DE89 3704 0044 0532 0130 01", "4111 1111 1111 1112",
      "PIN 4711", "PIN: 4711", "pin=4711", "PIN 471", "PUK 12345678", "TAN: 123456", "TAN 123456", "Code 4711", "Code: 123", "Tresor-Code ist 887766",
      "Kombination 123456", "Zahlenschloss 1234", "Kombination: 1234", "Passwort: Sonne123", "Passwort Sonne123", "Kennwort = geheim", "Passwort: Xy7!abc9",
      "password: hunter2", "Master-Passwort: x9", "Zugangscode: a1b2c3", "Recovery-Code: abcd-1234", "Wiederherstellungscode 99-88-77", "seed: abandon1",
      "abandon ability able about above absent absorb abstract absurd abuse access accident", "123456789012", "1234 5678 9012 3456", "9876 5432 1098 7654 321",
    ];
    const suffixes = ["", " Eurocard", " bitte prüfen", ".", ", danke"];
    let compared = 0;
    let missed = 0;
    for (const p of prefixes) for (const v of values) for (const s of suffixes) {
      const t = p + v + s;
      if (!oldFindings(t).length) continue;
      compared++;
      if (!looksSecret(t)) missed++;
    }
    expect(compared).toBeGreaterThan(1500);
    expect(missed, "texts the old rule recognised and the new one does not").toBe(0);
  });

  it("intended differences to 5ab975f are only the S6 false alarms", () => {
    for (const t of ["Vertragsnummer 4567 8901 2345", "Mein Sohn Tan 2001 geboren", "Kundennummer 123456789012", "AZ12 3456 beim Amtsgericht"]) {
      expect(oldFindings(t).length > 0, "old rule flagged it").toBe(true);
      expect(looksSecret(t), "new rule").toBe(false);
    }
  });
});

describe("S5: gaps closed", () => {
  it.each([
    "PIN-Nummer 4711", "PIN-Nr. 4711", "PIN Nummer 4711", "Pincode 4711", "PIN-Code 4711", "Geheimzahl 4711", "CVV 123", "CVC: 123", "Zahlencode 4711", "Entsperrcode 123456", "Handycode 123456",
  ])("PIN word %# with digits is sicher", (text) => {
    expect(klassen(text)).toEqual(["sicher:pin"]);
  });

  it.each(["PW: abc123", "Pwd: geheim1", "şifre: abc123", "Şifre: abc123", "parola: abc123", "mot de passe: abc123", "كلمة السر: abc123", "كلمة المرور: abc123"])(
    "password word %# with a value is sicher",
    (text) => {
      expect(klassen(text)).toEqual(["sicher:passwort"]);
    },
  );

  it("PW and Pwd only with a colon", () => {
    expect(looksSecret("PW Golf 2019")).toBe(false);
  });

  it.each([
    ["Karte ٤١١١ ١١١١ ١١١١ ١١١١", "karte"],
    ["Karte ۴۱۱۱ ۱۱۱۱ ۱۱۱۱ ۱۱۱۱", "karte"],
    ["Karte ４１１１ １１１１ １１１１ １１１１", "karte"],
    ["ＰＩＮ 4711", "pin"],
    ["4111–1111–1111–1111", "karte"],
    ["4111—1111—1111—1111", "karte"],
    ["4111·1111·1111·1111", "karte"],
    ["4111,1111,1111,1111", "karte"],
    ["DE89·3704·0044·0532·0130·00", "iban"],
    ["DE٨٩ ٣٧٠٤ ٠٠٤٤ ٠٥٣٢ ٠١٣٠ ٠٠", "iban"],
  ])("other digits and separators %#", (text, art) => {
    expect(klassen(text)).toEqual([`sicher:${art}`]);
  });

  it.each([
    ["OM", "018" + "0000000299123456"],
    ["YE", "CBYE" + "0001018000000000000000"],
    ["RU", "044525600" + "40702810412345678901"],
    ["SO", "1000" + "001001000100141"],
    ["NI", "BAPR" + "00000013000003558124"],
  ])("IBAN of country %s (SWIFT list) with a valid check sum is sicher", (country, bban) => {
    expect(klassen(iban(country, bban))).toEqual(["sicher:iban"]);
  });

  it("an IBAN form of a country outside the table is verdacht", () => {
    expect(klassen("QX12 3456 7890 1234 5678")).toEqual(["verdacht:iban"]);
  });
});

describe("S6: false alarms", () => {
  it.each([
    "Vertragsnummer 4567 8901 2345",
    "Mein Sohn Tan 2001 geboren",
    "Tan Yilmaz ist mein Bruder",
    "Bestatter Yilmaz, Tel. +49 221 123456784",
    "Imam +90 532 123 45 67",
    "Kundennummer 123456789012",
    "Sterbeurkunde 2024 000123 4567",
    "41.0082 28.9784",
    "Am 12.11.2026 - 15.11.2026",
    "Pin 300 Euro an die Tafel",
  ])("harmless text %# is not flagged", (text) => {
    expect(looksSecret(text)).toBe(false);
  });

  it("TAN counts written as TAN, with a colon or with six digits", () => {
    expect(hasSicher("TAN 4711")).toBe(true);
    expect(hasSicher("tan: 4711")).toBe(true);
    expect(hasSicher("Tan 123456")).toBe(true);
    expect(looksSecret("Tan 2001")).toBe(false);
  });

  it("a 12-digit number is never sicher", () => {
    expect(hasSicher("4567 8901 2345")).toBe(false);
    expect(looksSecret("4567 8901 2345")).toBe(true);
  });

  it("print replaces only a suspicious part; a sicher hit withholds the field", () => {
    const text = "Bitte die Familie informieren. Tresor-Code 8877 liegt beim Bruder. Danke.";
    const out = printSafe(text);
    expect(out).toBe(`Bitte die Familie informieren. ${PART_WITHHELD} liegt beim Bruder. Danke.`);
    expect(printSafe("Bitte informieren. PIN 4711. Danke.")).toBe(SECRET_WITHHELD);
  });
});

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);
const PIN = "Tresor PIN 4711";
const BASE = "http://localhost";
const write = (method: "PUT" | "PATCH", body: unknown, cookie: string) =>
  (method === "PUT" ? amanahPUT : amanahPATCH)(browserRequest(`${BASE}/api/amanah`, { method, headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }, cookie));

describe("S1 / N24 / N25 / S7: server check", () => {
  beforeEach(() => {
    resetRateLimits();
    resetServerRepository();
    clearOutbox();
    globalThis.__amanahMemoryStore = undefined;
    delete process.env.AMANAH_SERVER_STORAGE;
    delete process.env.DATABASE_URL;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("every text is checked once, also when there is a hit; the stored folder is read once", async () => {
    const d = fresh();
    d.ghuslKafan.notes = PIN;
    d.janazahWishes.additionalContacts = "Tresor-Code ist 887766";
    const detect = vi.fn(detectSecrets);
    const load = vi.fn(async () => fresh());
    const r = await checkSecretWrite({ ghuslKafan: d.ghuslKafan, janazahWishes: d.janazahWishes }, load, detect);
    expect(r.secrets).toEqual([{ path: "ghuslKafan.notes", art: "pin" }]);
    const calls = detect.mock.calls.map((c) => c[0]);
    expect(calls.filter((t) => t === PIN)).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("a new text longer than the limit is refused before any check", async () => {
    const detect = vi.fn(detectSecrets);
    const long = "pin:".repeat(MAX_TEXT_CHARS / 4 + 1);
    const r = await checkSecretWrite({ familyMessage: { ...fresh().familyMessage, familyLetter: long } }, async () => null, detect);
    expect(r.tooLong).toEqual([{ path: "familyMessage.familyLetter" }]);
    expect(detect.mock.calls.some((c) => c[0] === long)).toBe(false);
  });

  it("a 1 MB worst-case text in a request is answered within a few seconds and size limits come first", async () => {
    const cookie = await registerVerified(BASE, `f4-${crypto.randomUUID()}@test.invalid`, "testpass1");
    const d = fresh();
    d.ghuslKafan.notes = "pin:".repeat(250_000);
    const t0 = performance.now();
    const res = await write("PUT", d, cookie);
    expect(res.status).toBe(200);
    expect(performance.now() - t0).toBeLessThan(5000);
    const over = await write("PUT", JSON.stringify({ ghuslKafan: { notes: "PIN 4711 ".repeat(1_000_000) } }), cookie);
    expect(over.status).toBe(413);
  });

  it.each(SECRET_CHECKED_SECTIONS.map((s) => [s]))("S7: section %s refuses a new sicher text with path and kind", async (section) => {
    const d = fresh() as unknown as Record<string, unknown>;
    const value = Array.isArray(d[section]) ? [{ id: "x1", note: `Hinweis ${PIN}` }] : { ...(d[section] as object), note: `Hinweis ${PIN}` };
    const findings = newSecretFindings({ [section]: value } as Partial<AmanahOrdnerData>, null);
    expect(findings).toHaveLength(1);
    expect(findings[0].art).toBe("pin");
    expect(findings[0].path.startsWith(section)).toBe(true);
  });

  it("S7: the document storage place, emergency card and medical wishes are refused by the server", async () => {
    const cookie = await registerVerified(BASE, `f4-${crypto.randomUUID()}@test.invalid`, "testpass1");
    const d = fresh();
    d.documents = [{ ...(d.documents[0] ?? {}), id: "doc1", location: `Ordner im Tresor, ${PIN}` } as AmanahOrdnerData["documents"][number]];
    const res = await write("PUT", d, cookie);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.findings[0].path).toBe("documents[0].location");
    expect(JSON.stringify(body).includes("4711")).toBe(false);
  });

  it("N24: large whole numbers and object keys are checked", () => {
    const debts = [{ id: "d1", type: "debt_owed", description: "Kredit", amount: 4111111111111111 }] as unknown as AmanahOrdnerData["debtsAmanah"];
    expect(newSecretFindings({ debtsAmanah: debts }, null)).toEqual([{ path: "debtsAmanah[0].amount", art: "karte" }]);
    const keyed = { ...fresh().ghuslKafan, ["PIN 4711"]: "x" } as unknown as AmanahOrdnerData["ghuslKafan"];
    const f = newSecretFindings({ ghuslKafan: keyed }, null);
    expect(f).toHaveLength(1);
    expect(f[0].path.includes("4711")).toBe(false);
    expect(newSecretFindings({ debtsAmanah: [{ ...debts[0], amount: 1500 }] as AmanahOrdnerData["debtsAmanah"] }, null)).toEqual([]);
  });

  it("N25: sections that are not stored (free account) are not checked", async () => {
    vi.stubEnv("AMANAH_BILLING_ENFORCE", "true");
    vi.stubEnv("AMANAH_PLUS_LAUNCH_AT", "2000-01-01T00:00:00Z");
    const cookie = await registerVerified(BASE, `f4-${crypto.randomUUID()}@test.invalid`, "testpass1");
    const d = fresh();
    d.ghuslKafan.notes = PIN; // only in this browser: a free account does not store this section
    const res = await write("PUT", d, cookie);
    expect(res.status).toBe(200);
    expect((await res.json()).notStored).toContain("ghuslKafan");
    const stored = (await (await amanahGET(browserRequest(`${BASE}/api/amanah`, {}, cookie))).json()).data as AmanahOrdnerData;
    expect(stored.ghuslKafan.notes).toBe("");
    d.emergencyCard = { ...d.emergencyCard, allergies: PIN };
    expect((await write("PUT", d, cookie)).status).toBe(422);
  });
});

describe("S7 / N27: every output and the AI context are cleaned for all sections", () => {
  function oldEverywhere(): AmanahOrdnerData {
    const d = fresh();
    d.documents = [{ id: "doc1", type: "other", title: "Testament", location: `Tresor, ${PIN}` } as unknown as AmanahOrdnerData["documents"][number]];
    d.emergencyCard = { ...d.emergencyCard, name: "Fatima Test", allergies: PIN, illnesses: PIN, medications: PIN };
    d.medicalWishes = Object.fromEntries(Object.entries(d.medicalWishes).map(([k, v]) => [k, typeof v === "string" ? PIN : v])) as AmanahOrdnerData["medicalWishes"];
    d.inheritanceProfile = Object.fromEntries(Object.entries(d.inheritanceProfile).map(([k, v]) => [k, typeof v === "string" ? PIN : v])) as AmanahOrdnerData["inheritanceProfile"];
    d.janazahWishes = { ...d.janazahWishes, preferredFuneralDirector: PIN, messageToFamily: PIN };
    d.familyMessage = { ...d.familyMessage, keyWishesSummary: PIN };
    return d;
  }

  it("no document, package or export contains the value", () => {
    const d = oldEverywhere();
    const outputs: string[] = [];
    for (const doc of DOCUMENTS) outputs.push(JSON.stringify(doc.build(d, { includeHealth: true })));
    const all = new Set(PACKAGE_ITEMS.map((i) => i.id));
    outputs.push(JSON.stringify(buildPackage(d, all, all)));
    outputs.push(buildReadableEmergencyMarkdown(d));
    outputs.push(JSON.stringify(createEmergencyExportBundle(d)));
    outputs.push(JSON.stringify(sanitizeForOutput(d)));
    for (const out of outputs) expect(out.includes("4711"), "value in an output").toBe(false);
  });

  it("N27: the AI context holds no value", () => {
    const d = oldEverywhere();
    expect(JSON.stringify(buildFamilyMessageContext(d)).includes("4711")).toBe(false);
    expect(JSON.stringify(buildExtractContext(d, "Hallo")).includes("4711")).toBe(false);
  });
});

describe("N22 / N23 / N26", () => {
  beforeEach(() => {
    resetRateLimits();
    resetServerRepository();
    clearOutbox();
    globalThis.__amanahMemoryStore = undefined;
    delete process.env.AMANAH_SERVER_STORAGE;
    delete process.env.DATABASE_URL;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("N22: restoring a version with an old secret names it (path and kind) instead of taking it silently", async () => {
    vi.stubEnv("AMANAH_DATA_HISTORY", "true");
    const { POST: restorePOST } = await import("@/app/api/amanah/history/[id]/restore/route");
    const { GET: historyGET } = await import("@/app/api/amanah/history/route");
    const { HISTORY_COALESCE_MS } = await import("@/lib/server/data-history");
    const { getMemoryStore } = await import("@/lib/server/memory-store");
    const { getServerRepository } = await import("@/lib/server/repository");
    const email = `f4-${crypto.randomUUID()}@test.invalid`;
    const cookie = await registerVerified(BASE, email, "testpass1");
    const user = (await getServerRepository().findUserByEmail(email))!;
    const age = () => {
      for (const v of getMemoryStore().dataVersions) v.createdAt = new Date(v.createdAt.getTime() - HISTORY_COALESCE_MS - 1000);
    };
    const old = fresh();
    old.ghuslKafan.notes = PIN; // stored before the check existed
    await getServerRepository().saveAmanahData(user.id, old);
    age();
    expect((await write("PUT", { ...old, ghuslKafan: { ...old.ghuslKafan, notes: "weißes Tuch" } }, cookie)).status).toBe(200);
    age();
    const versions = (await (await historyGET(browserRequest(`${BASE}/api/amanah/history`, {}, cookie))).json()).versions as { id: string }[];
    const target = versions.at(-1)!;
    const res = await restorePOST(
      browserRequest(`${BASE}/api/amanah/history/${target.id}/restore`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }) }, cookie),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.secretFindings).toEqual([{ path: "ghuslKafan.notes", art: "pin" }]);
    expect(JSON.stringify(body.secretFindings).includes("4711")).toBe(false);
  });

  it("N23: the knowledge preview is off in production, whatever the variable says; staging may switch it on", async () => {
    const { isKnowledgePreviewEnabled } = await import("@/lib/flags/knowledge-preview");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "true");
    expect(isKnowledgePreviewEnabled()).toBe(false);
    vi.stubEnv("AMANAH_DEPLOYMENT_ENV", "staging");
    expect(isKnowledgePreviewEnabled()).toBe(true);
  });

  it("N26: every statement has an explicit status; organisational sentences without a source are 'ohne-beleg'", async () => {
    const rules = await import("@/lib/vorsorge/rule-texts");
    const all = [...Object.values(rules.RULE_SETS).flat(), ...Object.values(rules.OPTION_NOTES), rules.PRAYER_PLACE_SOURCE];
    for (const r of all) expect(["belegt", "zurueckgestellt", "ohne-beleg"]).toContain(r.status);
    expect(all.filter((r) => r.status === "ohne-beleg").map((r) => r.id).sort()).toEqual([
      "form:rule-texts:GHUSL_RULES.4",
      "form:rule-texts:PRAYER_RULES.2",
      "form:rule-texts:WOMEN_RULES.3",
    ]);
    for (const r of all.filter((x) => x.status === "belegt")) expect(r.text, r.id).toMatch(/Ṣaḥīḥ (al-Buḫārī|Muslim) \d|al-Muġnī(, Bd\.)? \d|Bidāya(t al-muǧtahid)?, Bd\. \d/);
  });
});

describe("Fable review 5: U1 and N29", () => {
  it.each(["PIN - 4711", "PIN-4711", "EC-Karte PIN - 4711", "PIN – 4711"])("dash between keyword and value %#: sicher", (text) => {
    expect(klassen(text)).toEqual(["sicher:pin"]);
  });

  it.each(["Karte 4111 1111 1111 1111, 12.03.2027", "01.12.2026 4111 1111 1111 1111 Abbuchung"])("a date next to a card number does not hide it %#", (text) => {
    expect(klassen(text)).toEqual(["sicher:karte"]);
  });

  it.each(["Nr4111111111111111", "VISA4111111111111111", "Tel 3782 822463 10005"])("glued or after a phone word %#: verdacht", (text) => {
    expect(klassen(text)).toEqual(["verdacht:karte"]);
  });

  it("the word Passwort-Manager and dates stay harmless", () => {
    for (const t of ["Passwort-Manager liegt im Safe", "Am 12.11.2026 - 15.11.2026", "Imam +49 170 12345678", "PIN-Code liegt bei der Bank"]) expect(looksSecret(t), "harmless").toBe(false);
  });

  it.each([
    ["4111    1111    1111    1111", "karte"],
    ["4111​1111​1111​1111", "karte"],
    ["4111­1111­1111­1111", "karte"],
    ["PIN‏ 4711", "pin"],
    ["PIN⁦ 4711", "pin"],
    ["IBANDE89370400440532013000", "iban"],
    ["PIN ४७११", "pin"],
    ["Karte ৪১১১ ১১১১ ১১১১ ১১১১", "karte"],
  ])("N29: format characters, wide gaps and other digit scripts %#", (text, art) => {
    expect(klassen(text)).toEqual([`sicher:${art}`]);
  });

  /** Generated variants: keyword × separator × value × prefix, cards and IBANs × separator × glued prefix × tail. */
  function variants(): string[] {
    const out: string[] = [];
    const keywords = ["PIN", "Pin", "pin", "PUK", "TAN", "Code", "PIN-Nr.", "Tresor-Code", "Kombination", "Zahlenschloss", "Passwort", "Kennwort", "password"];
    const seps = [" ", "-", " - ", "–", " – ", ":", ": ", " : ", "=", " = ", "  ", " ist ", " lautet "];
    const values = ["4711", "123456", "47 11", "4 7 1 1", "Sonne123", "Xy7!abc9"];
    const prefixes = ["", "EC-Karte ", "Tresor ", "Notiz: ", "(", "Bank "];
    for (const k of keywords) for (const sep of seps) for (const v of values) for (const p of prefixes) out.push(`${p}${k}${sep}${v}`);
    const cards = ["4111 1111 1111 1111", "4000 0566 5566 5556", "5500 0000 0000 0004", "3782 822463 10005"];
    const cardSeps = [" ", "-", ".", "", "  ", "    ", "–", "·", ", ", "/"];
    const glued = ["", "Nr", "VISA", "Karte ", "Nr. ", "Kreditkarte: ", "Hotel ", "Zahlungsmittel: ", "01.12.2026 "];
    const tails = ["", ", 12.03.2027", " 12/27", " gültig bis 12.03.2027", " Eurocard", ".", " 123"];
    for (const c of cards) for (const sep of cardSeps) for (const g of glued) for (const t of tails) out.push(`${g}${c.replace(/ /g, sep)}${t}`);
    for (const i of ["DE89 3704 0044 0532 0130 00", "TR33 0006 1005 1978 6457 8413 26"]) {
      for (const sep of cardSeps) for (const g of ["", "IBAN ", "IBAN", "Konto: "]) for (const t of ["", " bei der Bank", ", 12.03.2027"]) out.push(`${g}${i.replace(/ /g, sep)}${t}`);
    }
    return out;
  }

  it("U1: every generated variant the rule of 5ab975f recognised is still recognised", () => {
    let compared = 0;
    let missed = 0;
    for (const t of variants()) {
      if (!oldFindings(t).length) continue;
      compared++;
      if (!looksSecret(t)) missed++;
    }
    expect(compared).toBeGreaterThan(2500);
    expect(missed, "generated texts the old rule recognised and the new one does not").toBe(0);
  });
});

describe("Fable review 5: N28, N30, U3 (rule-info)", () => {
  beforeEach(() => {
    resetRateLimits();
    resetServerRepository();
    clearOutbox();
    globalThis.__amanahMemoryStore = undefined;
    delete process.env.AMANAH_SERVER_STORAGE;
    delete process.env.DATABASE_URL;
  });

  it("N28/N32: a secret in a date field is refused, an old value that is no date is taken; outputs check date fields", async () => {
    const card = (birthDate: string) => ({ emergencyCard: { ...fresh().emergencyCard, birthDate } }) as Partial<AmanahOrdnerData>;
    expect((await checkSecretWrite(card(`12.03.1956 ${PIN}`), async () => null)).secrets).toEqual([{ path: "emergencyCard.birthDate", art: "pin" }]);
    for (const ok of ["", "1956-03-12", "12.03.1956", "2026-12-01T10:00:00.000Z", "ca. 1950", "12.03.85", "März 2010"]) {
      expect((await checkSecretWrite(card(ok), async () => null)).secrets, "accepted").toEqual([]);
    }
    const { demoAmanahData } = await import("@/lib/domain/demo-data");
    expect((await checkSecretWrite(demoAmanahData, async () => null)).secrets).toEqual([]);
    const cookie = await registerVerified(BASE, `f5-${crypto.randomUUID()}@test.invalid`, "testpass1");
    const res = await write("PUT", { ...fresh(), ...card(PIN) }, cookie);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.code).toBe("secret_detected");
    expect(JSON.stringify(body).includes("4711")).toBe(false);
    // N32: a backup with an old value in a date field goes into a new account.
    expect((await write("PUT", { ...fresh(), ...card("ca. 1950") }, cookie)).status).toBe(200);
    const out = sanitizeForOutput({ ...fresh(), ...card(PIN) } as AmanahOrdnerData);
    expect(JSON.stringify(out).includes("4711")).toBe(false);
  });

  it("N30: the answer names at most 50 places and the total", async () => {
    const { secretWriteRejected } = await import("@/lib/server/secret-write-check");
    const debts = Array.from({ length: 200 }, (_, i) => ({ id: `d${i}`, type: "debt_owed", description: PIN })) as unknown as AmanahOrdnerData["debtsAmanah"];
    const res = await secretWriteRejected({ debtsAmanah: debts }, async () => null);
    const body = await res!.json();
    expect(res!.status).toBe(422);
    expect(body.findings).toHaveLength(50);
    expect(body.total).toBe(200);
  });

  it("U3: the stand-in text without preview promises the editorial source check, not an expert review", () => {
    const src = readFileSync("src/components/vorsorge/rule-info.tsx", "utf8");
    expect(src).toContain("erscheinen hier nach der redaktionellen Quellenprüfung");
    expect(src).not.toContain("nach der fachlichen Prüfung");
  });
});

describe("Fable review 6: N33", () => {
  it.each(["PIN (4711)", 'PIN "4711"', "PIN „4711“", "PIN No. 4711", "PIN, 4711", "PIN: - 4711", "Passwort - Sonne123", "Kennwort: \"geheim\""])("written as %s: sicher", (text) => {
    expect(hasSicher(text)).toBe(true);
  });

  it("harmless neighbours stay harmless", () => {
    for (const t of ["Passwort-Manager liegt im Safe", "Passwort - im Safe", "Passwort, das kennt mein Sohn", "PIN (siehe Ordner)", "Pin, 300 Euro", "PIN-Code liegt bei der Bank"]) expect(looksSecret(t), "harmless").toBe(false);
  });

  it("generated: keyword × bracket, quote, comma, 'No.' or dash × digits are all recognised", () => {
    const keywords = ["PIN", "Pin", "PUK", "TAN", "Geheimzahl", "PIN-Nr.", "Passwort", "Kennwort"];
    const leads = [" (", ' "', " „", " «", " [", " No. ", " no ", ", ", ": - ", " - ", " – ", ":(", ' = "'];
    const values = ["4711", "123456", "47 11"];
    let missed = 0;
    for (const k of keywords) for (const l of leads) for (const v of values) if (!hasSicher(`${k}${l}${v}`)) missed++;
    expect(missed, "generated variants not recognised").toBe(0);
  });
});

describe("Fable review 7: N36, N37", () => {
  it.each(["PIN, 2019 geändert", "PIN (2019 geändert)", "PIN - 2019 geändert", "Passwort - 12 Zeichen lang", "Kennwort: 12 Stellen"])("N36: a year or a count followed by a word is no value (%s)", (text) => {
    expect(looksSecret(text)).toBe(false);
  });

  it.each(["PIN; 4711", "PIN → 4711", "PIN -> 4711", "PIN => 4711", "PIN ist die 4711", "Kennwort-Sonne123"])("N37: written as %s: sicher", (text) => {
    expect(hasSicher(text)).toBe(true);
  });

  it("hyphen words without a digit stay harmless", () => {
    for (const t of ["Passwort-Manager liegt im Safe", "TAN-Liste 123456 Seiten", "PIN-Code liegt bei der Bank"]) expect(hasSicher(t), "harmless").toBe(false);
  });
});
