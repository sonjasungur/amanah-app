import "server-only";
import { isTestamentPreparationEnabled } from "@/lib/flags/testament-preparation";
import { FACHGEBIETE } from "@/lib/release/release-list";
import { fachgebieteFreigegeben } from "@/lib/release/erbrecht-freigabe";
import type { FaraidRegelwerkStatus } from "@/lib/release/erbrecht-typen";
import { getAuthenticatedUserId } from "@/lib/server/auth-utils";
import { checkRateLimit } from "@/lib/ai/rate-limit";
import { calculateFaraid } from "./calculate";
import { toString as fractionText } from "./fraction";
import { SUNNI_NUCLEAR_FAMILY_V1, isRuleSetDisplayable } from "./rulesets";
import type { FaraidCaseInput, HeirKey, RuleSet } from "./types";

/**
 * Server interface of the farāʾiḍ model calculation (Owner 02.12.2026). The rule logic never reaches the browser;
 * a result leaves the server only when all three gates are open:
 *  1. the rule set carries a recorded scholar review (isRuleSetDisplayable: scholar_reviewed, reviewedBy, reviewedAt),
 *  2. the testament-preparation flag is on,
 *  3. the subject areas religion and recht are released (release list of Strang C).
 * Today the rule set is unreviewed_draft, so every request is answered with 403 "gesperrt".
 */
export const ERBRECHNER_FACHGEBIETE = ["religion", "recht"] as const;

export interface ErbrechnerOptionen {
  ruleSet?: RuleSet;
  featureEnabled?: boolean;
  areas?: unknown;
}

export function erbrechnerFreigegeben({ ruleSet = SUNNI_NUCLEAR_FAMILY_V1, featureEnabled = isTestamentPreparationEnabled(), areas = FACHGEBIETE }: ErbrechnerOptionen = {}): boolean {
  return isRuleSetDisplayable(ruleSet, featureEnabled) && fachgebieteFreigegeben(ERBRECHNER_FACHGEBIETE, areas);
}

export function faraidRegelwerkStatus(opts: ErbrechnerOptionen = {}): FaraidRegelwerkStatus {
  const r = opts.ruleSet ?? SUNNI_NUCLEAR_FAMILY_V1;
  return { id: r.id, version: r.version, freigegeben: erbrechnerFreigegeben(opts) };
}

const HEIR_LABELS: Record<HeirKey, string> = { husband: "Ehemann", wives: "Ehefrau", sons: "Söhne", daughters: "Töchter", father: "Vater", mother: "Mutter" };

const BOOL_FIELDS = ["husband", "father", "mother", "grandparents", "sonsChildren", "differentReligionHeirs", "nonBiologicalChildren", "otherSpecialCircumstances"] as const;
const COUNT_FIELDS = ["wives", "sons", "daughters", "siblings"] as const;

/** Strict input check: exactly the fields of FaraidCaseInput, booleans and whole numbers 0–50. */
export function parseFaraidInput(body: unknown): FaraidCaseInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const erlaubt = new Set<string>(["deceasedGender", ...BOOL_FIELDS, ...COUNT_FIELDS]);
  if (Object.keys(b).some((k) => !erlaubt.has(k))) return null;
  if (b.deceasedGender !== "male" && b.deceasedGender !== "female") return null;
  if (BOOL_FIELDS.some((k) => typeof b[k] !== "boolean")) return null;
  if (COUNT_FIELDS.some((k) => typeof b[k] !== "number" || !Number.isInteger(b[k]) || (b[k] as number) < 0 || (b[k] as number) > 50)) return null;
  return b as unknown as FaraidCaseInput;
}

export type ModellrechnungAntwort =
  | { status: 403; body: { gesperrt: true } }
  | { status: 400; body: { fehler: string } }
  | { status: 200; body: { status: "blocked"; gruende: string[] } }
  | {
      status: 200;
      body: {
        status: "calculated";
        anteile: { label: string; anzahl: number; gesamt: string; jePerson: string }[];
        schritte: string[];
        regelwerk: { id: string; version: string; reviewedBy?: string; reviewedAt?: string };
      };
    };

/** The answer of POST /api/testament/modellrechnung. The lock is checked before the input is even read. */
export function modellrechnungAntwort(body: unknown, opts: ErbrechnerOptionen = {}): ModellrechnungAntwort {
  if (!erbrechnerFreigegeben(opts)) return { status: 403, body: { gesperrt: true } };
  const input = parseFaraidInput(body);
  if (!input) return { status: 400, body: { fehler: "Ungültige Eingabe." } };
  const ergebnis = calculateFaraid(input, opts.ruleSet ?? SUNNI_NUCLEAR_FAMILY_V1);
  if (ergebnis.status === "blocked") return { status: 200, body: { status: "blocked", gruende: ergebnis.reasons } };
  const r = ergebnis.ruleSet;
  return {
    status: 200,
    body: {
      status: "calculated",
      anteile: ergebnis.shares.map((s) => ({ label: HEIR_LABELS[s.heir], anzahl: s.count, gesamt: fractionText(s.groupShare), jePerson: fractionText(s.perPerson) })),
      schritte: ergebnis.steps.map((s) => s.rule),
      regelwerk: { id: r.id, version: r.version, reviewedBy: r.reviewedBy, reviewedAt: r.reviewedAt },
    },
  };
}

export type ModellrechnungAnfrageAntwort =
  | ModellrechnungAntwort
  | { status: 401; body: { fehler: string } }
  | { status: 429; body: { fehler: string }; retryAfterMs?: number };

export interface AnfrageBausteine {
  /** Session check as in the other dashboard APIs (cookie session, same origin). */
  nutzer: (request: Request) => Promise<string | null>;
  /** The existing in-memory limiter (src/lib/ai/rate-limit.ts). */
  rateLimit: (key: string) => { allowed: boolean; retryAfterMs?: number };
}

/** 20 calculations per user and minute. */
export const MODELLRECHNUNG_LIMIT = { max: 20, windowMs: 60_000 } as const;

const STANDARD_BAUSTEINE: AnfrageBausteine = {
  nutzer: getAuthenticatedUserId,
  rateLimit: (key) => checkRateLimit(key, MODELLRECHNUNG_LIMIT.max, MODELLRECHNUNG_LIMIT.windowMs),
};

/**
 * Order (coordinator 02.12.2026, risk 6): the lock (403) before anything else, then login (401), then the rate limit
 * (429), only then the body is read and checked (400) and calculated.
 */
export async function modellrechnungAnfrage(
  request: Request,
  opts: ErbrechnerOptionen = {},
  bausteine: AnfrageBausteine = STANDARD_BAUSTEINE,
): Promise<ModellrechnungAnfrageAntwort> {
  if (!erbrechnerFreigegeben(opts)) return { status: 403, body: { gesperrt: true } };
  const userId = await bausteine.nutzer(request);
  if (!userId) return { status: 401, body: { fehler: "Nicht angemeldet." } };
  const rate = bausteine.rateLimit(`modellrechnung:${userId}`);
  if (!rate.allowed) return { status: 429, body: { fehler: "Zu viele Anfragen. Bitte kurz warten." }, retryAfterMs: rate.retryAfterMs };
  const body = await request.json().catch(() => null);
  return modellrechnungAntwort(body, opts);
}
