/**
 * Client-safe loader for unreviewed content (rule boxes, burial checklists, letter templates).
 * The texts themselves live in server-only modules and are served by API routes that answer
 * `{ preview: false }` unless the knowledge preview is switched on (local development, staging
 * behind its password). Production never sets the switch, so the texts never reach the browser there.
 */

export type RuleSetId = "ghusl" | "kafan" | "prayer" | "women";

export type OptionNoteId = "washerWife" | "washerHusband" | "scentCamphor" | "notify" | "dignity";

/** What /api/vorsorge/regeln sends with the preview switch. */
/** A religious statement after the source check: "belegt" (with source) or "zurueckgestellt" (preview only, marked). */
export interface RuleText {
  id: string;
  text: string;
  status: "belegt" | "zurueckgestellt" | "ohne-beleg";
}

/** Only released rule texts are sent (Owner 02.12.2026, Fable RC-M3): sets may be empty, notes and source missing. */
export interface RuleResponse {
  rules: Record<RuleSetId, readonly RuleText[]>;
  notes: Partial<Record<OptionNoteId, RuleText>>;
  prayerPlaceSource?: RuleText;
  /** Set by the server: every text sent is released (RC-N6). */
  freigegeben?: boolean;
  /** Set by the server: rule boxes for which further texts exist but are not released. */
  unvollstaendig?: readonly RuleSetId[];
}

export const RULES_INCOMPLETE = "Diese Erläuterungen sind unvollständig: Noch nicht alle sind freigegeben.";

export const RULES_URL = "/api/vorsorge/regeln";

export type Unreviewed<T> = { preview: false } | ({ preview: true } & T);

const cache = new Map<string, Promise<unknown>>();

/** One request per URL and page load; a failed request may be tried again later. */
export function loadUnreviewed<T>(url: string): Promise<Unreviewed<T>> {
  let pending = cache.get(url) as Promise<Unreviewed<T>> | undefined;
  if (!pending) {
    pending = fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<Unreviewed<T>>) : ({ preview: false } as const)))
      .catch(() => ({ preview: false }) as const);
    cache.set(url, pending);
    void pending.then((v) => {
      if (!v.preview) cache.delete(url);
    });
  }
  return pending;
}

/** For tests. */
export function clearUnreviewedCache() {
  cache.clear();
}
