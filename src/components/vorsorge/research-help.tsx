"use client";

import { FieldHelp } from "@/components/help/field-help";
import { isFieldHelpId, type FieldHelpId } from "@/lib/help/types";

/**
 * The ⓘ help for a field, addressed by its key in recherche/hilfetexte-*.json (e.g. "janazah.kafan").
 * The registry (lib/help, Strang C) decides which keys exist; until a key is registered, an existing
 * help text (fallback) or nothing is shown. No own links to the knowledge centre.
 */
export function ResearchHelp({ helpKey, label, fallback }: { helpKey: string; label: string; fallback?: FieldHelpId }) {
  const id = isFieldHelpId(helpKey) ? helpKey : fallback;
  if (!id) return null;
  return <FieldHelp id={id} label={label} />;
}
