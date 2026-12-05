export type InheritanceTrafficLight = "green" | "yellow" | "red";
/** Codes of the keyword hints (texts: register ampel.text.<code>; logic: src/lib/release/erbrecht-ampel.ts). */
export type InheritanceHintCode = "alles" | "toechter" | "sadaqa-drittel" | "stiefkinder" | "nicht-muslimisch" | "ausland-firma" | "grunddaten";

/**
 * Client-safe shapes of what the server delivers after the subject-area release (types only, no texts).
 * The texts themselves are in src/lib/release/erbrecht-inhalte.json and leave the server only through
 * src/lib/release/erbrecht-freigabe.ts (server-only).
 */

/** Texts of the keyword traffic light (server side only; the client receives AmpelErgebnis). */
export interface AmpelTexte {
  labels: Record<InheritanceTrafficLight, string>;
  hinweis: string;
  texte: Record<InheritanceHintCode, string>;
}

export interface BequestHinweise {
  /** Released note on percentages, otherwise the neutral replacement text. */
  prozentHinweis: string;
  /** Question for the scholars; null unless the rule set and the subject area religion are released. */
  gelehrtenfrage: string | null;
}

export interface VorbereitungHinweise extends BequestHinweise {
  /** Help per step id (released text or the neutral replacement); steps not listed keep their neutral help. */
  schrittAussage: Record<string, string>;
  /** Released norm references per lawyer question (normId ?? id), each with its own release; others are left out. */
  normen: Record<string, string>;
  /** Shown once while at least one norm reference is locked; null when all are released. */
  normenErsatz: string | null;
}

/** Status of the farāʾiḍ rule set as the client may see it (no rule texts). */
export interface FaraidRegelwerkStatus {
  id: string;
  version: string;
  /** Rule set reviewed, preparation flag on and subject areas religion and recht released (server decision). */
  freigegeben: boolean;
}

/** What POST /api/testament/ampel answers after the release: status and the released texts, no rules. */
export interface AmpelErgebnis {
  status: InheritanceTrafficLight;
  label: string;
  hinweis: string;
  warnungen: string[];
  empfehlungen: string[];
}
