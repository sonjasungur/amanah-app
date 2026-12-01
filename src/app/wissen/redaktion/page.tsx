import Link from "next/link";
import { notFound } from "next/navigation";
import { isEditorialPreviewEnabled } from "@/lib/flags/knowledge-preview";
import { getSourcesByIds } from "@/lib/knowledge/sources";
import { KNOWLEDGE_AREAS, STATUS_LABELS, getEditorialQueue, getSourceCheck } from "@/modules/islamic-knowledge";
import { ENTRY_ARTICLE, FULL_ARTICLES, FULL_ARTICLES_STORED } from "@/modules/islamic-knowledge/full-articles";
import { countWithheld } from "@/modules/islamic-knowledge/full-articles/withheld";
import { RUBRICS, articlesInRubric } from "@/modules/islamic-knowledge/full-articles/rubrics";
import { CENTRE_REVIEW_STAGES, centreReviewState } from "@/modules/islamic-knowledge/full-articles/centre";
import { ARCHIVE_REASON_LABELS, archiveBySuccessor, legacyCatalogCounts, legacyCatalogOverview, type LegacyEntry } from "@/modules/islamic-knowledge/legacy-overview";
import { allResearchFieldHelp } from "@/lib/help/registry";

/** Decided per request: the preview switch is read at runtime (staging), never baked in at build time. */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Redaktion Wissenszentrum — intern",
  robots: { index: false, follow: false },
};

/**
 * Internal review overview. Never public: drafts are shown here for reviewers only.
 * AP22 EA-05.7: one stock, the 33 knowledge-centre articles (with a link to the reader view). The older catalog is an
 * archive below it: never added to the stock, grouped by the article that took each entry over (duplicates resolved),
 * and the entries without a successor listed for the owner's decision.
 */
export default function KnowledgeEditorialPage() {
  if (!isEditorialPreviewEnabled()) notFound();
  const queue = getEditorialQueue();
  const overview = legacyCatalogOverview();
  const legacy = new Map(overview.map((e) => [e.id, e]));
  const counts = legacyCatalogCounts(overview);
  const groups = archiveBySuccessor(overview);
  const takenOver = new Map(groups.map((g) => [g.article.id, g.entries.length]));
  const open = overview.filter((e) => e.reason === "offen");
  const stages = CENTRE_REVIEW_STAGES.map((x) => ({ ...x, count: FULL_ARTICLES.filter((a) => centreReviewState(a).stage === x.stage).length })).filter((x) => x.count > 0);
  const helpTexts = allResearchFieldHelp();

  return (
    <div className="max-w-5xl mx-auto px-4 py-10">
      <h1 className="text-2xl font-bold text-primary mb-2">Redaktion: Prüfstatus Wissenszentrum</h1>
      <div className="mb-8 rounded-xl border border-border bg-card p-4 text-sm space-y-1" data-testid="editorial-counts">
        <p>
          <strong data-testid="centre-count">Bestand: {counts.stock} Beiträge im Wissenszentrum</strong> (6 Rubriken)
          {ENTRY_ARTICLE ? ", dazu die Einstiegsseite" : ""}. Prüfstand:{" "}
          <span data-testid="centre-stage-counts">{stages.map((x) => `${x.count} × ${x.label}`).join(", ")}</span>.
        </p>
        <p className="text-muted">
          Nicht im Bestand: <span data-testid="legacy-count">Archiv mit {counts.archive} älteren Katalogeinträgen</span> – {counts.ersetzt} ersetzt,{" "}
          {counts.dublette} als Dublette zusammengeführt, {counts.zugeordnet} zugeordnet (Vorschlag), {counts.offen} ohne Nachfolger;{" "}
          {queue.filter((q) => q.public).length} öffentlich.
        </p>
        <p className="text-muted">
          <Link href="/wissen/redaktion/hilfetexte" className="text-primary underline" data-testid="help-texts-link">
            {helpTexts.length} Hilfetexte zu Formularfeldern
          </Link>{" "}
          (alle noch nicht fachlich geprüft).
        </p>
      </div>

      {/* Main stock: the knowledge centre */}
      <section aria-labelledby="hauptbestand" className="mb-14" data-testid="centre-stock">
        <h2 id="hauptbestand" className="text-xl font-bold text-primary mb-1">
          Bestand: Wissenszentrum ({FULL_ARTICLES.length} Beiträge)
        </h2>
        <p className="text-sm text-muted mb-5">
          Kundenansicht: so sieht die Leserin den Beitrag (Vorschau). Prüfansicht: Absatzarten, Quellen und Prüfstand.{" "}
          <Link href="/wissen/zentrum" className="text-primary underline">
            Einstieg des Wissenszentrums öffnen
          </Link>
        </p>
        {RUBRICS.map((r) => {
          const list = articlesInRubric(r.nr);
          if (!list.length) return null;
          return (
            <div key={r.nr} className="mb-7">
              <h3 className="text-lg font-bold text-primary mb-2">
                Rubrik {r.nr}. {r.title} <span className="text-sm font-normal text-muted">({list.length})</span>
              </h3>
              <ul className="space-y-2">
                {list.map((a) => {
                  const state = centreReviewState(a);
                  return (
                    <li key={a.id} className="rounded-xl border border-border bg-card p-3" data-testid="centre-stock-article">
                      <span className="font-semibold">{a.readerQuestion ?? a.title}</span>
                      <span className="block text-xs text-muted">
                        {a.id} · Version {a.version} · Prüfstatus: {state.label} · offen: {state.openReviews.join(", ") || "nichts"}
                        {takenOver.get(a.id) ? ` · übernimmt ${takenOver.get(a.id)} Archiveinträge` : ""}
                        {(() => {
                          const w = countWithheld(FULL_ARTICLES_STORED.find((x) => x.id === a.id)!);
                          return w.total ? ` · zurückgestellt (Quellenprüfung): ${w.total}${w.waitingForOwner ? `, davon ${w.waitingForOwner} bis zum Nachtrag K-Q1/K-Q3` : ""}` : "";
                        })()}
                      </span>
                      <span className="mt-1 flex flex-wrap gap-x-4 text-sm">
                        <Link href={`/wissen/zentrum/artikel/${a.id}`} className="text-primary underline" data-testid="customer-view-link">
                          Kundenansicht
                        </Link>
                        <Link href={`/wissen/redaktion/artikel/${a.id}`} className="text-primary underline">
                          Prüfansicht
                        </Link>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      {/* Archive: the older catalog, grouped by successor */}
      <section aria-labelledby="archiv" data-testid="legacy-catalog">
        <h2 id="archiv" className="text-xl font-bold text-primary mb-1">
          Archiv: älterer Katalog ({counts.archive} Einträge, nicht Bestand)
        </h2>
        <p className="text-sm text-muted mb-5">
          Frühere Artikel, Kulturfilter-Karten, Seitentexte und Startentwürfe. Sie zählen nicht zum Bestand und werden nicht eigenständig ausgeliefert. Wo ein
          Beitrag des Wissenszentrums das Thema übernommen hat, führt die alte Adresse in der Vorschau dorthin. Mehrere Einträge zum selben Thema sind damit
          in einem Beitrag zusammengeführt.
        </p>
        <div className="space-y-6" data-testid="archive-groups">
          {groups.map((g) => (
            <div key={g.article.id} className="rounded-xl border border-border p-4" data-testid="archive-group">
              <h3 className="font-bold text-primary">
                <Link href={`/wissen/zentrum/artikel/${g.article.id}`} className="underline">
                  {g.article.readerQuestion ?? g.article.title}
                </Link>{" "}
                <span className="text-sm font-normal text-muted">übernimmt {g.entries.length} {g.entries.length === 1 ? "Eintrag" : "Einträge"}</span>
              </h3>
              <div className="mt-3 space-y-2">
                {g.entries.map((e) => (
                  <ArchiveEntry key={e.id} entry={e} queueItem={queue.find((q) => q.article.id === e.id)!} />
                ))}
              </div>
            </div>
          ))}
        </div>
        {open.length > 0 && (
          <div className="mt-8" data-testid="archive-open">
            <h3 className="text-lg font-bold text-primary mb-1">{ARCHIVE_REASON_LABELS.offen} ({open.length})</h3>
            <p className="text-sm text-muted mb-3">
              Kein Beitrag des Wissenszentrums behandelt diese Fragen bisher. Zu entscheiden: in einen Beitrag aufnehmen (nach fachlicher Prüfung) oder
              endgültig verwerfen.
            </p>
            <div className="space-y-2">
              {open.map((e) => (
                <ArchiveEntry key={e.id} entry={legacy.get(e.id)!} queueItem={queue.find((q) => q.article.id === e.id)!} />
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

type QueueItem = ReturnType<typeof getEditorialQueue>[number];

/** One archived entry: why it is archived and where it leads; the old text and its review state on request. */
function ArchiveEntry({ entry, queueItem }: { entry: LegacyEntry; queueItem: QueueItem }) {
  const { article, missing, blockedSources, issues, public: isPublic } = queueItem;
  const area = KNOWLEDGE_AREAS.find((a) => a.id === article.area);
  return (
    <details className="rounded-xl border border-border bg-card p-4" data-testid="legacy-entry" data-reason={entry.reason}>
      <summary className="cursor-pointer">
        <span className="font-semibold">{article.title}</span>{" "}
        <span className="text-xs text-muted">
          [{STATUS_LABELS[article.status]}
          {isPublic ? " · öffentlich" : ""}] · {area ? `${area.letter}. ${area.title}` : article.area} · {article.subtopicId}
          {article.legacy?.claimedStatus ? ` · früher markiert: ${article.legacy.claimedStatus}` : ""}
        </span>
        <span className="block text-xs mt-1" data-testid={entry.reason === "ersetzt" ? "legacy-replaced-by" : `legacy-${entry.reason}`}>
          {ARCHIVE_REASON_LABELS[entry.reason]}
          {entry.successor ? (
            <>
              {": "}
              {entry.replacedBy.length > 1
                ? entry.replacedBy.map((a, i) => (
                    <span key={a.id}>
                      {i > 0 && ", "}
                      <Link href={`/wissen/zentrum/artikel/${a.id}`} className="text-primary underline">
                        {a.readerQuestion ?? a.title}
                      </Link>
                    </span>
                  ))
                : (
                    <Link href={`/wissen/zentrum/artikel/${entry.successor.id}`} className="text-primary underline">
                      {entry.successor.readerQuestion ?? entry.successor.title}
                    </Link>
                  )}
            </>
          ) : null}
          {entry.duplicateOf ? ` · Dublette von „${entry.duplicateOf.title}“` : ""}
          {entry.note ? ` · ${entry.note}` : ""}
        </span>
      </summary>
      <div className="mt-3 space-y-2 text-sm">
        <p className="whitespace-pre-wrap">{article.body}</p>
        {article.differingOpinions && <p className="italic">Auffassungen: {article.differingOpinions}</p>}
        <p>
          Quellen:{" "}
          {article.sourceIds.length ? getSourcesByIds(article.sourceIds).map((s) => s.reference).join(" · ") : "keine — muss vor Quellenprüfung ergänzt werden"}
        </p>
        <p>Fehlende Prüfungen: {missing.length ? missing.join(", ") : "keine"}</p>
        {issues.length > 0 && <p className="text-danger">Strukturprobleme: {issues.join(" ")}</p>}
        {blockedSources.length > 0 && (
          <ul className="text-danger">
            {blockedSources.map((id) => (
              <li key={id}>
                {id}: {getSourceCheck(id)?.finding ?? "nicht geprüft"}
              </li>
            ))}
          </ul>
        )}
        {article.editorialNotes?.map((n) => (
          <p key={n} className="text-warning">
            Offen: {n}
          </p>
        ))}
        {article.corrections?.map((c) => (
          <p key={c.reason} className="text-muted">
            Korrigiert {c.date} (Version {article.version}): {c.reason}
          </p>
        ))}
        {article.legacy && (
          <p className="text-muted">
            Herkunft: {article.legacy.file} ({article.legacy.recordId})
          </p>
        )}
        <Link href={`/wissen/redaktion/paket/${article.id}`} className="text-primary underline">
          Prüfpaket öffnen (druckbar)
        </Link>
      </div>
    </details>
  );
}
