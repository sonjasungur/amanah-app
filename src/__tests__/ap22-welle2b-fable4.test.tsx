/**
 * Fable review 4 (PRUEFUNG-FABLE-STRANG-B.md, section 10): S1 runtime, S2 regressions, S5 gaps,
 * S6 false alarms. All test data is synthetic (test card numbers, IBANs with computed check digits).
 * Test names and assertion messages never contain the values.
 */
import { describe, expect, it } from "vitest";
import { detectSecrets, hasSicher, looksSecret, normalizeForCheck, PART_WITHHELD, printSafe, SECRET_WITHHELD } from "@/lib/validation/secret-guard";
import { secretFindings as oldFindings } from "./fixtures/secret-rules-5ab975f/secret-guard";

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
