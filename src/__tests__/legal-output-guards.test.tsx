import { existsSync, readFileSync, readdirSync } from "fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { demoAmanahData } from "@/lib/domain/demo-data";
import { inheritanceConversationPoints } from "@/lib/domain/validation";
import { isInheritanceHintsEnabled } from "@/lib/flags/inheritance-hints";
import { inheritanceFields } from "@/lib/modules/fields";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { FullPrintView } from "@/components/print/print-views";
import PdfPage from "@/app/dashboard/pdf/page";
import TestamentPage from "@/app/dashboard/testament/page";
import { TestamentErbe } from "@/app/dashboard/testament/testament-client";
import { ampelAnfrage } from "@/lib/release/erbrecht-ampel";
import { EINTRAEGE_FREIGEGEBEN, FREIGEGEBEN } from "./helpers/erbrecht-freigabe";
import { I18nProvider } from "@/lib/i18n/context";

const profile = (over: Partial<typeof defaultAmanahData.inheritanceProfile> = {}) => ({ ...defaultAmanahData.inheritanceProfile, ...over });
const VERDICTS = /Keine Auffälligkeiten|Möglicher Konflikt|Klärungsbedarf|Erste Hinweise:|passt nach islamischen/;

describe("inheritance hints: the verdict is locked", () => {
  beforeEach(() => useAmanahStore.setState({ ...structuredClone(defaultAmanahData) }));
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless the flag is exactly true", () => {
    expect(isInheritanceHintsEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_AMANAH_INHERITANCE_HINTS", "1");
    expect(isInheritanceHintsEnabled()).toBe(false);
  });

  it("the page shows questions, never a verdict, even for text the keyword check would flag", () => {
    useAmanahStore.setState({ inheritanceProfile: profile({ desiredWasiyyah: "alles an meinen Sohn", stepchildren: true }) });
    render(<I18nProvider><TestamentPage /></I18nProvider>);
    const text = screen.getByTestId("inheritance-conversation-points").textContent!;
    expect(text).toContain("Stiefkinder");
    expect(document.body.textContent).not.toMatch(VERDICTS);
  });

  it("the printed sheet shows no verdict either and says it is no will", () => {
    useAmanahStore.setState({ inheritanceProfile: profile({ desiredWasiyyah: "alles an meinen Sohn" }) });
    render(<I18nProvider><PdfPage /></I18nProvider>);
    expect(document.body.textContent).not.toMatch(VERDICTS);
  });

  it("the flag alone does not bring the verdict back: the subject areas religion and recht are not released", () => {
    vi.stubEnv("NEXT_PUBLIC_AMANAH_INHERITANCE_HINTS", "true");
    useAmanahStore.setState({ inheritanceProfile: profile({ desiredWasiyyah: "alles an meinen Sohn" }) });
    render(<I18nProvider><TestamentPage /></I18nProvider>);
    expect(screen.getByTestId("inheritance-conversation-points")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(VERDICTS);
  });

  it("with the flag and the simulated release the verdict comes from the server, marked as no check", async () => {
    useAmanahStore.setState({ inheritanceProfile: profile({ desiredWasiyyah: "alles an meinen Sohn" }) });
    const bausteine = { nutzer: async () => "u1", rateLimit: () => ({ allowed: true }) };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const a = await ampelAnfrage(new Request("http://localhost/api/testament/ampel", { method: "POST", body: init?.body as string }), { flag: true, areas: FREIGEGEBEN, eintraege: EINTRAEGE_FREIGEGEBEN }, bausteine);
      return new Response(JSON.stringify(a.body), { status: a.status });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<I18nProvider><TestamentErbe ampelFreigegeben /></I18nProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Hinweise abrufen" }));
    await waitFor(() => expect(document.body.textContent).toContain("Erste Hinweise: Möglicher Konflikt"));
    expect(document.body.textContent).toContain("keine Prüfung");
    expect(document.body.textContent).toContain("passt nach islamischen Erbgrundsätzen nicht");
    vi.unstubAllGlobals();
  });

  it("without login the person gets a clear message instead of the hints (AB-9)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ fehler: "Nicht angemeldet." }), { status: 401 })));
    render(<I18nProvider><TestamentErbe ampelFreigegeben /></I18nProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Hinweise abrufen" }));
    await waitFor(() => expect(screen.getByTestId("inheritance-hints-message").textContent).toContain("Bitte melde dich an"));
    expect(document.body.textContent).not.toMatch(VERDICTS);
    vi.unstubAllGlobals();
  });
});

describe("neutral conversation points", () => {
  it("come from facts and do not judge or quote the free text", () => {
    const points = inheritanceConversationPoints(profile({ desiredWasiyyah: "alles an Mustermann", foreignProperty: true }));
    expect(points).toHaveLength(2);
    expect(points.join(" ")).not.toContain("Mustermann");
    expect(points.join(" ")).not.toMatch(/darf|muss|verboten|unzulässig|passt nicht|1\/3|Drittel/i);
  });

  it("are empty without any information", () => {
    expect(inheritanceConversationPoints(profile())).toEqual([]);
  });
});

describe("free-text fields", () => {
  it("do not state a religious limit and say they are only notes", () => {
    // AP22 Welle 2 B (D-16): Sadaqa Jariya is entered on its own page; the old profile note is only shown.
    expect(inheritanceFields.some((f) => f.key === "desiredSadaqaJariya")).toBe(false);
    for (const key of ["desiredWasiyyah"]) {
      const field = inheritanceFields.find((f) => f.key === key)!;
      expect(field.label).toContain("unverbindlich");
      expect(field.label).not.toMatch(/1\/3|Drittel/);
      expect(field.helpText).toContain("Nur eine Notiz");
    }
  });
});

describe("complete printout", () => {
  beforeEach(() => useAmanahStore.setState({ ...structuredClone(defaultAmanahData) }));

  it("cannot read as a will, a power of attorney or an advance directive", () => {
    useAmanahStore.setState({ ...structuredClone(demoAmanahData) });
    render(<FullPrintView />);
    const text = screen.getByTestId("full-print-view").textContent!;
    expect(text).not.toContain("Mein Wille");
    expect(text).toContain("Vorsorge-Übersicht");
    // Repeated on every printed page (table head).
    expect(screen.getByTestId("doc-page-notice").closest("thead")).not.toBeNull();
    expect(screen.getByTestId("doc-status").textContent).toContain("Kein Testament, keine Vollmacht, keine Patientenverfügung, keine Betreuungsverfügung");
    for (const label of ["(keine Patientenverfügung)", "(keine Vollmacht)", "(kein Testament)", "Formfragen klärt ein Anwalt oder Notar."]) {
      expect(text).toContain(label);
    }
    expect(text).not.toContain("Bevollmächtigte Person");
  });

  it("even empty, it says what it is not", () => {
    render(<FullPrintView />);
    expect(screen.getByTestId("doc-status").textContent).toContain("Kein Testament");
  });

  it("is not offered under a title that sounds like a will", () => {
    render(<I18nProvider><PdfPage /></I18nProvider>);
    const card = screen.getByTestId("export-full");
    expect(card.textContent).toContain("Gesamtübersicht");
    expect(card.textContent).toContain("Kein Testament");
    expect(card.textContent).not.toContain("Mein Wille");
  });
});

describe("locked flags outside the isolated test", () => {
  const LOCKED = /NEXT_PUBLIC_AMANAH_(TESTAMENT_PREPARATION|INHERITANCE_HINTS)\s*[:=]\s*["']?true/;

  it("no deployment file turns them on", () => {
    const candidates = [
      ...readdirSync(".").filter((f) => (f.startsWith(".env") && f.endsWith(".example")) || /^docker-compose|^Dockerfile/.test(f)),
      ...(existsSync("scripts") ? readdirSync("scripts", { recursive: true, encoding: "utf8" }).map((f) => `scripts/${f}`).filter((f) => /\.(sh|ya?ml|env|mjs|py)$/.test(f)) : []),
      ...(existsSync(".github/workflows") ? readdirSync(".github/workflows").map((f) => `.github/workflows/${f}`) : []),
    ];
    expect(candidates.length).toBeGreaterThan(0);
    for (const file of candidates) expect(readFileSync(file, "utf8"), file).not.toMatch(LOCKED);
  });

  it("the build refuses them outside its own folder", () => {
    const config = readFileSync("next.config.ts", "utf8");
    expect(config).toContain('"NEXT_PUBLIC_AMANAH_TESTAMENT_PREPARATION", "NEXT_PUBLIC_AMANAH_INHERITANCE_HINTS"');
    expect(config).toContain("Locked feature flags are on outside the isolated e2e build");
  });

  it("the normal e2e run does not include the flagged suite", () => {
    expect(readFileSync("playwright.config.ts", "utf8")).toContain('testDir: "./e2e"');
    expect(readFileSync("playwright.flags.config.ts", "utf8")).toContain('testDir: "./e2e-flags"');
  });
});

describe("module form accessibility", () => {
  it("connects every label and help text to its field", () => {
    render(<I18nProvider><TestamentPage /></I18nProvider>);
    const note = screen.getByLabelText(/Notizen zur Waṣiyya/);
    expect(note.tagName).toBe("TEXTAREA");
    expect(document.getElementById(note.getAttribute("aria-describedby")!)?.textContent).toContain("Nur eine Notiz");
    expect(screen.getByLabelText("Anzahl Söhne").tagName).toBe("INPUT");
    expect(screen.getByLabelText("Verheiratet?").tagName).toBe("SELECT");
  });
});
