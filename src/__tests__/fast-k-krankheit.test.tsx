/**
 * Strang K (Abnahmepunkt 8 und 1-M1): "Wünsche bei Krankheit" structured after the research (U1–U10),
 * field help bound by the ids of hilfetexte-krankheit.json and released only by the server, the
 * assistant no longer writes a general place of documents into the place of the Patientenverfügung
 * (Fable 8-M2), Betreuung and Barzakh with choices. Old free texts are kept and printed.
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { migrateRawData, normalizeData } from "@/lib/domain/migration";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { SECRET_WITHHELD } from "@/lib/validation/secret-like";
import { SECRET_CHECKED_SECTIONS } from "@/lib/validation/protected-sections";
import {
  MEDICAL_HELP_KEYS,
  MEDICAL_WISHES_NOTE,
  VENTILATION_LABELS,
  WISH_SUFFIX,
  MEDICAL_PACKAGE_NOTE,
  ORGAN_DONATION_NOTE,
  RESUSCITATION_LABELS,
  NUTRITION_LABELS,
  PAIN_SEDATION_LABELS,
  END_OF_LIFE_RELIGIOUS_LABELS,
  RESUSCITATION_LEGEND,
  directiveRows,
  hasReligiousMedicalWishes,
  hasTreatmentWishes,
  legacyMedicalEntries,
  medicalStructured,
  medicalWishesRows,
  normalizeMedicalStructured,
} from "@/lib/vorsorge/medical-wishes";
import { CARE_HOUSING_LABELS, careDirectiveRows } from "@/lib/vorsorge/care-barzakh";
import { buildGesamt } from "@/lib/documents/model";
import { buildPackage } from "@/lib/vorsorge/emergency-package";
import { buildReadableEmergencySections } from "@/lib/export/readable-emergency-export";
import { applyConfirmedUpdates } from "@/lib/guided-flow/apply-confirmed-updates";
import { DIRECTIVE_LOCATION_PATH, DOCTOR_CONTACTS_APPEND_PATH, isAllowedFieldPath } from "@/lib/guided-flow/config";
import { getQuestionById } from "@/lib/guided-flow/question-plan";
import { getNextGuidedQuestion, isQuestionAnswered } from "@/lib/guided-flow/flow-engine";
import { getModuleProgress } from "@/lib/domain/validation";
import { newSecretFindings } from "@/lib/server/secret-write-check";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/krankheit", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const fresh = (): AmanahOrdnerData => structuredClone(defaultAmanahData);

/** Modules are reset after each test, so pages and the store are loaded together. */
async function loadUi(state: AmanahOrdnerData) {
  const { useAmanahStore } = await import("@/lib/store/use-amanah-store");
  const { I18nProvider } = await import("@/lib/i18n/context");
  useAmanahStore.setState({ ...state, saveStatus: "idle" });
  return { useAmanahStore, I18nProvider };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("@/components/vorsorge/research-help");
  vi.resetModules();
});

/** A folder from before: only the 9 free texts of the first version, filled by the old assistant. */
function legacyFolder(): AmanahOrdnerData {
  const d = fresh();
  d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester", phone: "0176 1111" }];
  d.medicalWishes = {
    ...d.medicalWishes,
    medicalWishes: "Keine Geräte, wenn es aussichtslos ist",
    religiousWishes: "Yā-Sīn lesen",
    imamSeelsorge: "Imam Yusuf, Mevlana Moschee",
    dignityBoundaries: "Pflege durch Frauen",
    whoSpeaksToDoctors: "Meine Schwester Amina",
    documentLocation: "Ordner zu Hause, Regal",
    openQuestionsDoctor: "Prognose?",
    openQuestionsLawyer: "",
    openQuestionsImam: "Hirntod?",
  };
  d.careDirective = { ...d.careDirective, excludedGuardian: "Onkel Karim", religiousWishes: "Halal-Essen", careHousingWishes: "Zu Hause bleiben", languageFamilyNotes: "Türkisch" };
  d.barzakhPlan = { ...d.barzakhPlan, familyFirstCheck: "Schulden beim Nachbarn", culturalExclusions: "Kein 40. Tag" };
  return d;
}

describe("Altdaten: verlustfreie Übernahme", () => {
  it("keeps every old text after loading, normalising twice and importing; no structure is invented", () => {
    const old = legacyFolder();
    const raw = JSON.parse(JSON.stringify(old)) as Record<string, unknown>;
    const once = migrateRawData(raw);
    const twice = normalizeData(normalizeData(once));
    for (const data of [once, twice]) {
      expect(data.medicalWishes).toMatchObject(old.medicalWishes);
      expect(data.medicalWishes.wishes).toBeUndefined();
      expect(data.careDirective).toMatchObject(old.careDirective);
      expect(data.barzakhPlan).toMatchObject({ familyFirstCheck: "Schulden beim Nachbarn", culturalExclusions: "Kein 40. Tag" });
    }
    expect(medicalStructured(once.medicalWishes)).toMatchObject({ ventilation: "", painAndSedation: [], doctorContacts: [] });
    expect(legacyMedicalEntries(once.medicalWishes).map((e) => e.key)).toEqual(["whoSpeaksToDoctors", "documentLocation"]);
  });

  it("normalisation drops unknown values (also options withdrawn after K-M2)", () => {
    const w = normalizeMedicalStructured({
      ventilation: "always",
      resuscitation: "no",
      painAndSedation: ["accept_shortening", "no_shortening", "strong_relief", "nonsense"],
      endOfLifeReligious: ["all_relatives_welcome", "muslim_relatives_only", "qibla"],
      doctorContacts: [{ id: "p1", name: "Amina" }, { id: "p1", name: "Amina" }, { name: "" }],
      extra: "x",
    })!;
    expect(w.ventilation).toBe("");
    // K2-N1: the former "no" meant the same as "unexpected_only" and is read as it.
    expect(w.resuscitation).toBe("unexpected_only");
    expect(w.painAndSedation).toEqual(["strong_relief"]);
    expect(w.endOfLifeReligious).toEqual(["qibla", "all_relatives_welcome"]);
    expect(w.doctorContacts).toEqual([{ id: "p1", name: "Amina" }]);
    expect("extra" in w).toBe(false);
    // "unsure" stands alone.
    expect(normalizeMedicalStructured({ painAndSedation: ["strong_relief", "talk"] })!.painAndSedation).toEqual(["talk"]);
  });

  it("progress counts the choices and the old texts alike", () => {
    const d = fresh();
    expect(hasTreatmentWishes(d.medicalWishes)).toBe(false);
    d.medicalWishes.wishes = { ...medicalStructured(d.medicalWishes), ventilation: "talk", endOfLifeReligious: ["qibla"] };
    expect(hasTreatmentWishes(d.medicalWishes)).toBe(true);
    expect(hasReligiousMedicalWishes(d.medicalWishes)).toBe(true);
    expect(getModuleProgress(d, "krankheit").percent).toBe(100);
    expect(getModuleProgress(normalizeData(legacyFolder()), "krankheit").percent).toBe(100);
  });
});

describe("Ausgaben", () => {
  function structuredFolder(): AmanahOrdnerData {
    const d = normalizeData(legacyFolder());
    d.medicalWishes.wishes = {
      ...medicalStructured(d.medicalWishes),
      ventilation: "bridge_only",
      painAndSedation: ["strong_relief", "stay_awake"],
      organDonation: "family_with_imam",
      endOfLifeReligious: ["talqin", "qibla"],
      doctorContacts: [{ id: "p1", name: "Amina" }, { name: "Dr. Kaya" }],
    };
    d.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "vorhanden", location: "Hausarztpraxis" }];
    return d;
  }

  it("rows: choices first, own words, old texts as 'früher eingetragen'; the old place never as the place of the Patientenverfügung", () => {
    const rows = Object.fromEntries(medicalWishesRows(structuredFolder()).filter(([, v]) => v !== null));
    expect(rows[`Künstliche Beatmung ${WISH_SUFFIX}`]).toBe(VENTILATION_LABELS.bridge_only);
    expect(rows["Religiöse Begleitung"]).toContain("Talqīn");
    expect(rows[`Weitere Wünsche zur Behandlung ${WISH_SUFFIX}`]).toBe("Keine Geräte, wenn es aussichtslos ist");
    expect(rows["Vertrauensperson für Gespräche mit Ärzten (keine Vollmacht)"]).toBe("Amina, Dr. Kaya");
    expect(rows["Wer darf mit Ärzten sprechen? (früher eingetragen)"]).toBe("Meine Schwester Amina");
    expect(rows["Ort von Dokumenten (früher eingetragen)"]).toBe("Ordner zu Hause, Regal");
    expect(Object.keys(rows).some((k) => k.includes("Patientenverfügung liegt"))).toBe(false);
    expect(Object.fromEntries(directiveRows(structuredFolder()))["Wo liegt die Patientenverfügung"]).toBe("Hausarztpraxis");
  });

  it("8-M2: without a Patientenverfügung, no output names the old general place as its place", () => {
    const d = normalizeData(legacyFolder());
    d.emergencyCard.hasPatientenverfuegung = false;
    const pkg = buildPackage(d, new Set(["vollmacht"]), new Set());
    const rows = Object.fromEntries(pkg.notfall[0].rows.map((r) => [r.label, r.value]));
    expect(rows["Wo liegt die Patientenverfügung"]).toBeUndefined();
    expect(rows["Ort von Dokumenten (früher eingetragen)"]).toBe("Ordner zu Hause, Regal");
    const readable = buildReadableEmergencySections(d).flatMap((s) => s.items);
    expect(readable.find((i) => i.label === "Wo liegt die Patientenverfügung")?.value).toBe("—");
    expect(readable.find((i) => i.label === "Ort von Dokumenten (früher eingetragen)")?.value).toBe("Ordner zu Hause, Regal");
  });

  it("PDF overall document, emergency package and readable export carry the structured wishes and the notice", () => {
    const d = structuredFolder();
    const doc = buildGesamt(d);
    const text = JSON.stringify(doc);
    expect(text).toContain("Wünsche zur medizinischen Behandlung (keine Patientenverfügung)");
    expect(text).toContain(VENTILATION_LABELS.bridge_only);
    expect(text).toContain(MEDICAL_WISHES_NOTE);
    expect(text).toContain("Ort von Dokumenten (früher eingetragen)");
    expect(text).toContain("Onkel Karim");
    const pkg = buildPackage(d, new Set(["gesundheit", "vollmacht"]), new Set(["gesundheit"]));
    const health = Object.fromEntries(pkg.notfall.find((s) => s.id === "gesundheit")!.rows.map((r) => [r.label, r.value]));
    expect(health[`Künstliche Beatmung ${WISH_SUFFIX}`]).toBe(VENTILATION_LABELS.bridge_only);
    expect(health["Hinweis"]).toBe(MEDICAL_PACKAGE_NOTE);
    expect(health["Imam / Seelsorge"]).toBe("Imam Yusuf, Mevlana Moschee");
    const vollmacht = Object.fromEntries(pkg.notfall.find((s) => s.id === "vollmacht")!.rows.map((r) => [r.label, r.value]));
    expect(vollmacht["Wo liegt die Patientenverfügung"]).toBe("Hausarztpraxis");
    expect(vollmacht["Patientenverfügung"]).toBe("Vorhanden");
    const readable = buildReadableEmergencySections(d).flatMap((s) => s.items);
    expect(readable.find((i) => i.label === `Schmerzbehandlung und Sedierung ${WISH_SUFFIX}`)?.value).toContain("starken Mitteln");
  });

  it("secrets in the new and old free texts are withheld in every output and refused by the server", () => {
    const d = structuredFolder();
    d.medicalWishes.medicalWishes = "PIN 4711";
    d.careDirective.careHousingWishes = "Passwort: geheim123";
    expect(JSON.stringify(buildGesamt(d))).not.toContain("4711");
    expect(JSON.stringify(buildGesamt(d))).not.toContain("geheim123");
    expect(JSON.stringify(buildGesamt(d))).toContain(SECRET_WITHHELD);
    const pkg = buildPackage(d, new Set(["gesundheit"]), new Set(["gesundheit"]));
    expect(JSON.stringify(pkg)).not.toContain("4711");
    expect(SECRET_CHECKED_SECTIONS).toEqual(expect.arrayContaining(["medicalWishes", "careDirective"]));
    expect(new Set(SECRET_CHECKED_SECTIONS).size).toBe(SECRET_CHECKED_SECTIONS.length);
    const findings = newSecretFindings({ medicalWishes: { ...d.medicalWishes, openQuestionsDoctor: "IBAN DE89 3704 0044 0532 0130 00" } }, fresh());
    expect(findings).toEqual(expect.arrayContaining([expect.objectContaining({ path: "medicalWishes.openQuestionsDoctor", art: "iban" })]));
  });

  it("care directive: contact link, housing choice, notes", () => {
    const d = normalizeData(legacyFolder());
    d.careDirective = { ...d.careDirective, excludedGuardian: "Amina", excludedGuardianId: "p1", careHousing: "facility_muslim" };
    const rows = Object.fromEntries(careDirectiveRows(d));
    expect(rows["Nicht gewünscht"]).toBe("Amina");
    expect(rows["Wohnen bei Pflegebedarf"]).toBe(CARE_HOUSING_LABELS.facility_muslim);
    expect(rows["Weitere Wünsche zu Pflege und Wohnen"]).toBe("Zu Hause bleiben");
    expect(normalizeData({ ...d, careDirective: { ...d.careDirective, careHousing: "castle" as never } }).careDirective.careHousing).toBeUndefined();
  });
});

describe("Ausfüll-Assistent (Fable 8-M2)", () => {
  it("asks for the place of the Patientenverfügung and writes it into the document list, never into the old field", () => {
    const q = getQuestionById("gf-doc-location")!;
    expect(q.fieldPath).toBe(DIRECTIVE_LOCATION_PATH);
    expect(q.questionText).toContain("Patientenverfügung");
    expect(isAllowedFieldPath("medicalWishes.documentLocation")).toBe(false);
    expect(isAllowedFieldPath("medicalWishes.whoSpeaksToDoctors")).toBe(false);
    const { data, applied } = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value: "Ordner zu Hause", confidence: "high", moduleId: "krankheit" }]);
    expect(applied).toEqual([DIRECTIVE_LOCATION_PATH]);
    expect(data.medicalWishes.documentLocation).toBe("");
    expect(data.documents.find((x) => x.type === "patientenverfuegung")).toMatchObject({ location: "Ordner zu Hause", status: "vorhanden" });
    expect(data.emergencyCard.hasPatientenverfuegung).toBe(true);
    expect(isQuestionAnswered(data, q)).toBe(true);
  });

  it("'keine' is no place; without a Patientenverfügung the question is not asked", () => {
    const r = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value: "Keine, habe ich nicht", confidence: "high", moduleId: "krankheit" }]);
    expect(r.applied).toEqual([]);
    expect(r.data.documents).toEqual([]);
    const d = fresh();
    d.emergencyCard.hasPatientenverfuegung = false;
    expect(isQuestionAnswered(d, getQuestionById("gf-doc-location")!)).toBe(true);
    const order = ["gf-patientenverfuegung", "gf-doc-location"].map((id) => getQuestionById(id)!.priority);
    expect(order[0]).toBeLessThan(order[1]);
    expect(getNextGuidedQuestion(d, [], ["gf-ec1-name", "gf-ec1-phone", "gf-patientenverfuegung"]).question?.id).not.toBe("gf-doc-location");
  });

  it("an existing place is not overwritten; secrets are refused", () => {
    const d = fresh();
    d.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "vorhanden", location: "Notar" }];
    const r = applyConfirmedUpdates(d, [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value: "Schrank", confidence: "high", moduleId: "krankheit" }]);
    expect(r.rejected[0]).toContain("Konflikt");
    expect(r.data.documents[0].location).toBe("Notar");
    const s = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value: "Tresor, PIN 4711", confidence: "high", moduleId: "krankheit" }]);
    expect(s.applied).toEqual([]);
  });

  it("the person for doctors is added to the list and linked to a matching contact", () => {
    const d = fresh();
    d.familyMembers = [{ id: "p1", name: "Amina", relation: "Schwester" }];
    const r = applyConfirmedUpdates(d, [
      { fieldPath: DOCTOR_CONTACTS_APPEND_PATH, label: "", value: "Amina", confidence: "high", moduleId: "krankheit" },
      { fieldPath: DOCTOR_CONTACTS_APPEND_PATH, label: "", value: "Dr. Kaya", confidence: "high", moduleId: "krankheit" },
      { fieldPath: DOCTOR_CONTACTS_APPEND_PATH, label: "", value: "amina", confidence: "high", moduleId: "krankheit" },
    ]);
    expect(medicalStructured(r.data.medicalWishes).doctorContacts).toEqual([{ id: "p1", name: "Amina" }, { name: "Dr. Kaya" }]);
    expect(r.data.medicalWishes.whoSpeaksToDoctors).toBe("");
  });
});

describe("Hilfetexte: Anbindung und Gate", () => {
  const KEYS = Object.values(MEDICAL_HELP_KEYS);

  it("binds all 17 ids of hilfetexte-krankheit.json, each once", () => {
    expect(KEYS).toHaveLength(17);
    expect(new Set(KEYS).size).toBe(17);
    // After integration with Strang C the ids must match its content file exactly.
    const file = "src/lib/help/content/hilfetexte-krankheit.json";
    if (existsSync(file)) {
      const ids = (JSON.parse(readFileSync(file, "utf8")) as { felder: { feldId?: string; id?: string }[] }).felder.map((f) => f.feldId ?? f.id);
      expect([...KEYS].sort()).toEqual([...ids].sort());
    }
  });

  it("every id sits at a field of the page (with a stand-in for the help module)", async () => {
    vi.doMock("@/components/vorsorge/research-help", () => ({ ResearchHelp: ({ helpKey }: { helpKey: string }) => <span data-testid={`rh-${helpKey}`} /> }));
    const d = normalizeData(legacyFolder());
    d.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "vorhanden", location: "" }];
    await loadUi(d);
    const { default: Page } = await import("@/app/dashboard/krankheit/page");
    render(<Page />);
    for (const key of KEYS) expect(screen.getAllByTestId(`rh-${key}`).length, key).toBe(1);
  });

  it("without the preview switch the server sends no religious, medical or legal part of any of these texts", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "");
    const { GET } = await import("@/app/api/help/[id]/route");
    for (const id of KEYS) {
      const res = await GET(new Request(`http://localhost/api/help/${encodeURIComponent(id)}`), { params: Promise.resolve({ id }) });
      if (res.status === 404) continue; // not registered in this stand: nothing is sent at all
      const { help } = (await res.json()) as { help: Record<string, unknown> };
      expect(help.restricted, id).toBe(true);
      for (const part of ["vorgabe", "auffassungen", "spielraum", "fachauskunft", "beispiele", "hinweis"]) expect(help[part], `${id} ${part}`).toBeUndefined();
      expect(help.quellen, id).toEqual([]);
      if (Array.isArray(help.bereiche) && help.bereiche.length) {
        expect(help.begriff, id).toBeUndefined();
        expect(help.entscheidung, id).toBeUndefined();
      }
    }
  });

  it("the page shows no field help while the help module has no released text, and labels stay neutral", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("AMANAH_KNOWLEDGE_PREVIEW", "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "x" }), { status: 404 })));
    await loadUi(normalizeData(legacyFolder()));
    const { default: Page } = await import("@/app/dashboard/krankheit/page");
    const { container } = render(<Page />);
    expect(screen.getByTestId("medical-not-directive").textContent).toContain("Das ist keine Patientenverfügung");
    // No researched text in the client: none of its sentences or sources appears on the page.
    const html = container.innerHTML;
    for (const banned of ["IIFA", "Ibn Taymiyya", "§ 1827", "Fiqh", "verkürzt das Leben"]) expect(html).not.toContain(banned);
    vi.unstubAllGlobals();
  });
});

describe("Seite Krankheit: Bedienung", () => {
  it("choices save into the structure, old texts stay until deleted on purpose, the old place can be taken over", async () => {
    const { useAmanahStore } = await loadUi(normalizeData(legacyFolder()));
    const { default: Page } = await import("@/app/dashboard/krankheit/page");
    render(<Page />);
    act(() => {
      fireEvent.click(screen.getByTestId("medical-ventilation-bridge_only"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("medical-pain-strong_relief"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("medical-pain-talk_side_effects"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("medical-doctor-contacts-member-p1"));
    });
    const w = medicalStructured(useAmanahStore.getState().medicalWishes);
    expect(w).toMatchObject({ ventilation: "bridge_only", painAndSedation: ["strong_relief", "talk_side_effects"], doctorContacts: [{ id: "p1", name: "Amina" }] });
    expect(useAmanahStore.getState().medicalWishes.whoSpeaksToDoctors).toBe("Meine Schwester Amina");
    expect(screen.getByTestId("medical-legacy-whoSpeaksToDoctors").textContent).toContain("Meine Schwester Amina");

    act(() => {
      fireEvent.click(screen.getByTestId("directive-old-place-take"));
    });
    const s = useAmanahStore.getState();
    expect(s.documents.find((x) => x.type === "patientenverfuegung")).toMatchObject({ location: "Ordner zu Hause, Regal", status: "vorhanden" });
    expect(s.medicalWishes.documentLocation).toBe("");
    expect(s.emergencyCard.hasPatientenverfuegung).toBe(true);

    act(() => {
      fireEvent.click(screen.getByTestId("directive-status-fehlt"));
    });
    expect(useAmanahStore.getState().emergencyCard.hasPatientenverfuegung).toBe(false);
  });

  it("Betreuung shows the religious wishes of 'Krankheit' instead of asking again; Barzakh lists first checks", async () => {
    const d = normalizeData(legacyFolder());
    d.medicalWishes.wishes = { ...medicalStructured(d.medicalWishes), endOfLifeReligious: ["halal_food"] };
    const { useAmanahStore, I18nProvider } = await loadUi(d);
    const { default: Betreuung } = await import("@/app/dashboard/betreuung/page");
    const { unmount } = render(<I18nProvider><Betreuung /></I18nProvider>);
    expect(screen.getByTestId("care-religious-reference").textContent).toContain("Halal-Ernährung");
    act(() => {
      fireEvent.click(screen.getByTestId("care-housing-home"));
    });
    expect(useAmanahStore.getState().careDirective.careHousing).toBe("home");
    unmount();
    const { default: Barzakh } = await import("@/app/dashboard/barzakh/page");
    render(<I18nProvider><Barzakh /></I18nProvider>);
    act(() => {
      fireEvent.click(screen.getByTestId("barzakh-first-check-debts_amanah"));
    });
    expect(useAmanahStore.getState().barzakhPlan.firstChecks).toEqual(["debts_amanah"]);
    expect(screen.getByTestId("barzakh-cultural-legacy").textContent).toContain("Kein 40. Tag");
  });
});

describe("Nachprüfung Fable Abschnitt 7 (K-M1 bis K-N7)", () => {
  it("K-M1: resuscitation and nutrition name the situation; every treatment line says 'Wunsch, keine Patientenverfügung'; organ donation has its fixed sentence", () => {
    expect(RESUSCITATION_LEGEND).toContain("In welcher Lage");
    expect(RESUSCITATION_LABELS.unexpected_only).toContain("wenn Ärzte keine Aussicht auf Besserung mehr sehen");
    expect(NUTRITION_LABELS.no_with_care).toContain("wenn Ärzte keine Aussicht auf Besserung mehr sehen");
    const d = fresh();
    d.medicalWishes.wishes = { ...medicalStructured(d.medicalWishes), resuscitation: "unexpected_only", artificialNutrition: "no_with_care", organDonation: "no" };
    const rows = medicalWishesRows(d).filter(([, v]) => v !== null);
    expect(rows.find(([l]) => l.startsWith("Wiederbelebung"))).toEqual([`Wiederbelebung bei Herz-Kreislauf-Stillstand ${WISH_SUFFIX}`, RESUSCITATION_LABELS.unexpected_only]);
    expect(rows.find(([l]) => l.startsWith("Künstliche Ernährung"))![0]).toContain(WISH_SUFFIX);
    expect(rows.find(([l]) => l.startsWith("Organspende"))![0]).toContain("keine Erklärung zur Organspende");
    const part1 = buildPackage(d, new Set(["gesundheit"]), new Set(["gesundheit"])).notfall[0].rows;
    expect(part1.find((r) => r.label.startsWith("Wiederbelebung"))!.label).toContain(WISH_SUFFIX);
    expect(part1.find((r) => r.label === "Hinweis")!.value).toBe(MEDICAL_PACKAGE_NOTE);
    expect(ORGAN_DONATION_NOTE).toBe("Das ist keine Erklärung zur Organspende.");
  });

  it("K-M2: no option presumes a shortened life, names Yā-Sīn or limits the room to Muslim relatives", () => {
    const all = [...Object.values(PAIN_SEDATION_LABELS), ...Object.values(END_OF_LIFE_RELIGIOUS_LABELS)].join(" | ");
    for (const banned of ["Lebensverkürzung", "Yā-Sīn", "nur muslimische Angehörige"]) expect(all).not.toContain(banned);
  });

  it("K-M3: card 'Nein' and document 'vorhanden' never print two answers; the assistant writes both places", () => {
    const d = fresh();
    d.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "vorhanden", location: "Schrank" }];
    d.emergencyCard.hasPatientenverfuegung = false;
    const items = buildReadableEmergencySections(d).flatMap((s) => s.items).filter((i) => i.label.startsWith("Patientenverfügung"));
    expect(items).toEqual([{ label: "Patientenverfügung", value: "Vorhanden" }]);
    const pkg = buildPackage(d, new Set(["vollmacht"]), new Set()).notfall[0].rows.filter((r) => r.label.startsWith("Patientenverfügung"));
    expect(pkg).toEqual([{ label: "Patientenverfügung", value: "Vorhanden" }]);

    const r = applyConfirmedUpdates(fresh(), [{ fieldPath: "emergencyCard.hasPatientenverfuegung", label: "", value: false, confidence: "high", moduleId: "krankheit" }]);
    expect(r.data.emergencyCard.hasPatientenverfuegung).toBe(false);
    expect(r.data.documents.find((x) => x.type === "patientenverfuegung")?.status).toBe("fehlt");
    // Entered in the document list only: the assistant does not ask again.
    const e = fresh();
    e.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "pruefen", location: "" }];
    expect(isQuestionAnswered(e, getQuestionById("gf-patientenverfuegung")!)).toBe(true);
  });

  it("K-N5: 'in Arbeit' counts as a status in the overview", async () => {
    const { getCriticalMissing } = await import("@/lib/domain/validation");
    const e = fresh();
    expect(getCriticalMissing(e)).toContain("Patientenverfügung-Status");
    e.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "pruefen", location: "" }];
    expect(getCriticalMissing(e)).not.toContain("Patientenverfügung-Status");
  });

  it("K-N2: a negation anywhere in the answer is no place", () => {
    for (const value of ["ich habe keine", "weiß nicht", "Habe noch nichts"]) {
      const r = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value, confidence: "high", moduleId: "krankheit" }]);
      expect(r.applied, value).toEqual([]);
      expect(r.data.emergencyCard.hasPatientenverfuegung, value).toBeNull();
    }
  });

  it("K-N3 / K-M3: the page points out the old place with a one-click takeover; the emergency card shows the status read only", async () => {
    const { useAmanahStore, I18nProvider } = await loadUi(normalizeData(legacyFolder()));
    const { default: Page } = await import("@/app/dashboard/krankheit/page");
    const { unmount } = render(<Page />);
    expect(screen.getByTestId("directive-old-place-hint").textContent).toContain("Ordner zu Hause, Regal");
    act(() => {
      fireEvent.click(screen.getByTestId("directive-old-place-hint-take"));
    });
    expect(useAmanahStore.getState().documents.find((x) => x.type === "patientenverfuegung")?.location).toBe("Ordner zu Hause, Regal");
    expect(screen.queryByTestId("directive-old-place-hint")).toBeNull();
    unmount();
    const { default: Card } = await import("@/app/dashboard/notfallkarte/page");
    render(<I18nProvider><Card /></I18nProvider>);
    expect(screen.getByTestId("directive-status-reference").textContent).toContain("Ja, unterschrieben");
  });
});

describe("Nachprüfung 2 (K2-N1 bis K2-N5)", () => {
  it("K2-N1: one resuscitation option per meaning; a stored 'no' is kept as the same wish", () => {
    const labels = Object.values(RESUSCITATION_LABELS);
    expect(labels.filter((l) => l.includes("keine Aussicht auf Besserung"))).toHaveLength(1);
    const d = migrateRawData(JSON.parse(JSON.stringify({ ...fresh(), medicalWishes: { ...fresh().medicalWishes, wishes: { version: 1, resuscitation: "no" } } })));
    expect(medicalStructured(d.medicalWishes).resuscitation).toBe("unexpected_only");
  });

  it("K2-N2: the note stands before the treatment lines in part 1", () => {
    const d = fresh();
    d.medicalWishes.wishes = { ...medicalStructured(d.medicalWishes), ventilation: "talk" };
    const labels = buildPackage(d, new Set(["gesundheit"]), new Set(["gesundheit"])).notfall[0].rows.map((r) => r.label);
    expect(labels.indexOf("Hinweis")).toBeGreaterThanOrEqual(0);
    expect(labels.indexOf("Hinweis")).toBeLessThan(labels.findIndex((l) => l.startsWith("Künstliche Beatmung")));
  });

  it("K2-N3: real places with 'nicht', 'kein' or 'nein' in them are kept; whole negations are not", () => {
    for (const value of ["Im Schrank, nicht im Keller", "Beim Notar Dr. Keiner"]) {
      const r = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value, confidence: "high", moduleId: "krankheit" }]);
      expect(r.applied, value).toEqual([DIRECTIVE_LOCATION_PATH]);
      expect(r.data.documents[0].location).toBe(value);
    }
    for (const value of ["Nein", "Keine Patientenverfügung", "Nein, habe ich nicht", "nicht vorhanden"]) {
      const r = applyConfirmedUpdates(fresh(), [{ fieldPath: DIRECTIVE_LOCATION_PATH, label: "", value, confidence: "high", moduleId: "krankheit" }]);
      expect(r.applied, value).toEqual([]);
    }
  });

  it("K2-N4: no warning about an emergency-card answer that can no longer be entered", () => {
    const d = fresh();
    d.emergencyCard.hasPatientenverfuegung = true;
    d.documents = [{ id: "d1", type: "patientenverfuegung", title: "Patientenverfügung", status: "fehlt", location: "" }];
    expect(JSON.stringify(buildGesamt(d))).not.toContain("Notfallkarte sagt");
    const rows = buildPackage(d, new Set(["vollmacht"]), new Set()).notfall[0].rows.filter((r) => r.label === "Patientenverfügung");
    expect(rows).toEqual([{ label: "Patientenverfügung", value: "Fehlt noch" }]);
  });

  it("K2-N5: the own-words field asks for the situation", async () => {
    await loadUi(fresh());
    const { default: Page } = await import("@/app/dashboard/krankheit/page");
    render(<Page />);
    expect(document.body.textContent).toContain("Bitte die Lage mitbeschreiben");
  });
});
