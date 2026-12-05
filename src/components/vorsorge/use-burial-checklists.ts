"use client";

import { useEffect, useState } from "react";
import type { AmanahOrdnerData } from "@/lib/domain/types";
import { checklistQuery, type ChecklistResult, type ChecklistTarget } from "@/lib/burial/checklists";
import { burialChecklistTargets, burialDecision } from "@/lib/vorsorge/burial-decision";
import { loadUnreviewed } from "@/lib/vorsorge/unreviewed";

/**
 * For printouts: loads the checklists of the chosen targets from the server. Returns a lookup for
 * DocOptions.burialChecklist, or undefined while loading and when the server sends nothing (no preview).
 */
export function useBurialChecklistLookup(data: Pick<AmanahOrdnerData, "janazahWishes" | "burialPreference">): ((t: ChecklistTarget) => ChecklistResult | undefined) | undefined {
  const queries = burialChecklistTargets(burialDecision(data)).map(({ target }) => checklistQuery(target));
  const key = queries.join("|");
  const [loaded, setLoaded] = useState<{ key: string; results: Map<string, ChecklistResult> } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const list = key.split("|");
    void Promise.all(list.map((q) => loadUnreviewed<ChecklistResult>(`/api/bestattung/checkliste?${q}`))).then((answers) => {
      if (!alive) return;
      const results = new Map<string, ChecklistResult>();
      answers.forEach((a, i) => {
        if (a.preview) results.set(list[i], { entries: a.entries, missing: a.missing, freigegeben: a.freigegeben, unvollstaendig: a.unvollstaendig });
      });
      setLoaded({ key, results });
    });
    return () => {
      alive = false;
    };
  }, [key]);
  if (!loaded || loaded.key !== key || loaded.results.size === 0) return undefined;
  return (t) => loaded.results.get(checklistQuery(t));
}
