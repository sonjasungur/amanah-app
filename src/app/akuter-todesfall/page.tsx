import { Disclaimer } from "@/components/ui/disclaimer";
import Link from "next/link";
import { linkButtonClassName } from "@/components/ui/button";
import { TopicFunctionLinks, TopicHero } from "@/components/marketing/topic-page";
import { publicPageMetadata } from "@/lib/seo/public-pages";
import { isKnowledgePreviewEnabled } from "@/lib/flags/knowledge-preview";
import { contentHash, isReleased } from "@/lib/release/release-list";

export const metadata = publicPageMetadata("/akuter-todesfall");

/**
 * Fable check 01.12.2026 (4-M1): publicly only neutral first orientation. Steps with religious or legal detail need the
 * editorial release (or the preview on staging); until then they are not delivered. Step 7 follows the research
 * BESTATTUNG-UEBERFUEHRUNG-DOKUMENTE.md (no universal document list, EA-13.2).
 */
export const dynamic = "force-dynamic";

const PUBLIC_STEPS = [
  { title: "Arzt rufen", desc: "Hausarzt oder ärztlichen Bereitschaftsdienst (116 117) anrufen, im Notfall 112. Die Ärztin oder der Arzt stellt die Todesbescheinigung aus." },
  { title: "Engste Angehörige informieren", desc: "Familie, Ehepartner und enge Verwandte benachrichtigen." },
  { title: "Bestatter oder Moschee kontaktieren", desc: "Einen Bestatter, der islamische Bestattungen begleitet, oder die örtliche Moschee anrufen. Sie besprechen mit euch die nächsten Schritte." },
];

const DETAIL_STEPS = [
  { title: "Ghusl und Kafan ansprechen", desc: "Bestatter oder Moschee fragen, wer das übernimmt und was zu tun ist." },
  { title: "Janazah-Gebet vorbereiten", desc: "Moschee kontaktieren für Salāt al-Janāzah. Zeit und Ort abstimmen." },
  { title: "Zeitpunkt der Bestattung klären", desc: "Mit Bestatter, Moschee und Friedhof abstimmen. Wünsche des Verstorbenen beachten." },
  {
    title: "Standesamt und Unterlagen",
    desc: "Die Sterbeurkunde stellt das Standesamt aus. Welche weiteren Unterlagen nötig sind, hängt vom Bundesland und vom Fall ab (zum Beispiel bei einer Überführung); das klärt der Bestatter mit euch.",
  },
  { title: "Schulden / Amanah / Familienwünsche prüfen", desc: "Offene Schulden, anvertraute Güter und dokumentierte Wünsche klären." },
];

/** The detail steps, bound to their wording: a release for other content is void. */
const DETAILS_RELEASED = isReleased("seite", "akuter-todesfall-schritte", 1, contentHash(DETAIL_STEPS));

export default function AkuterTodesfallPage() {
  const steps = [...PUBLIC_STEPS, ...(isKnowledgePreviewEnabled() || DETAILS_RELEASED ? DETAIL_STEPS : [])].map((st, i) => ({ ...st, num: i + 1 }));
  return (
    <div>
      <TopicHero
        eyebrow="Soforthilfe für Angehörige"
        title="Jemand ist gestorben — was jetzt?"
        image="janazah"
        intro={<p>Ruhe bewahren. Diese 24-Stunden-Schritte helfen dir und deiner Familie.</p>}
      />
      <div className="max-w-5xl mx-auto px-4 py-10 md:py-14">
        <ol className="space-y-4">
          {steps.map((step) => (
            <li key={step.num} className="flex gap-4 md:gap-5 rounded-2xl bg-card gold-frame p-5 md:p-6">
              <span className="flex-shrink-0 w-11 h-11 rounded-full wasiyya-cta flex items-center justify-center font-bold">{step.num}</span>
              <div>
                <h2 className="font-semibold text-primary-dark text-lg">{step.title}</h2>
                <p className="text-muted mt-1">{step.desc}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-muted" data-testid="akut-weitere-schritte">
          Waschung, Leichentuch, Gebet, Unterlagen und Fristen besprechen Bestatter und Moschee mit euch; das hängt vom Bundesland und vom
          Einzelfall ab.
        </p>

        <TopicFunctionLinks
          title="Vorsorgen, damit die Familie später nichts suchen muss"
          actions={[
            { href: "/dashboard/notfallkarte", label: "Notfallkarte", text: "Kontakte, Allergien und Medikamente für den Ernstfall." },
            { href: "/dashboard/bestattung", label: "Bestattung oder Überführung", text: "Bestatter, Moschee und Wünsche zur Beisetzung." },
            { href: "/dashboard/notfallpaket", label: "Notfallpaket", text: "Die wichtigsten Angaben für die Familie zum Ausdrucken." },
          ]}
        />

        <div className="mt-10 rounded-2xl gold-frame bg-card p-6 text-center">
          <p className="text-sm text-muted mb-4">Dieser Bereich ist kostenlos und ohne Verkaufsdruck.</p>
          <Link href="/wissen" className={linkButtonClassName({ variant: "outline" })}>
            Wissen zu Janazah
          </Link>
        </div>

        <div className="mt-8"><Disclaimer type="islamic" /></div>
      </div>
    </div>
  );
}
