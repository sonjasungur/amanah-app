import type { FieldHelpEntry } from "@/lib/help/types";
import type { FullArticle } from "@/modules/islamic-knowledge/full-articles";
import { detectAreas } from "./content-areas";
import type { Fachgebiet } from "./release-list";

/**
 * Fable Strang C H3: the subject areas a delivered article or help text touches, derived from its content. The release
 * list must name at least these (test); a release needs every one of them.
 */
const ORDER: Fachgebiet[] = ["religion", "medizin", "recht"];
const sortAreas = (s: Set<Fachgebiet>) => ORDER.filter((a) => s.has(a));

export function articleAreas(a: FullArticle): Fachgebiet[] {
  const areas = new Set<Fachgebiet>(["religion"]);
  const texts = [
    a.title,
    a.summary,
    a.readerQuestion ?? "",
    a.leadAnswer ?? "",
    a.nextStep ?? "",
    a.differingOpinions,
    ...a.sections.flatMap((s) => [s.title, ...s.paragraphs.map((p) => p.text)]),
    ...(a.faq ?? []).flatMap((f) => [f.question, f.answer]),
    ...(a.topics ?? []).flatMap((t) => [t.title, t.withoutRegulation, t.nextStep]),
  ];
  for (const t of texts) for (const x of detectAreas(t)) areas.add(x);
  if (a.sources.law.length || a.sections.some((s) => s.paragraphs.some((p) => p.kind === "recht"))) areas.add("recht");
  return sortAreas(areas);
}

const FROM_HELP: Record<string, Fachgebiet> = { islamisch: "religion", medizinisch: "medizin", rechtlich: "recht" };

export function helpAreas(e: FieldHelpEntry): Fachgebiet[] {
  const areas = new Set<Fachgebiet>(e.bereiche.map((b) => FROM_HELP[b]));
  const texts = [e.begriff, e.vorgabe, e.auffassungen, e.spielraum, e.entscheidung, e.fachauskunft, e.hinweis, ...(e.beispiele ?? []), ...e.quellen.map((q) => q.text)];
  for (const t of texts) if (t) for (const x of detectAreas(t)) areas.add(x);
  return sortAreas(areas);
}
