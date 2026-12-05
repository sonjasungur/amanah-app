"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { DUA_NOTE, LETTER_GREETINGS, LETTER_PHRASES, LETTER_PHRASES_NOTICE, LETTER_RECIPIENTS, LETTER_TOPICS, hasPhrase, recipientFromContacts, type LetterRecipient } from "@/lib/family-letter/phrases";
import { useAmanahStore } from "@/lib/store/use-amanah-store";

/**
 * AP22 EA-17.1: optional wording help for the family letter. A click adds the sentence as a new
 * paragraph at the end of the letter; nothing is replaced, and the sentence can be changed freely.
 */
export function LetterPhrases({ onTake, onGreeting }: { onTake: (phrase: string) => void; onGreeting?: (greeting: string) => void }) {
  const uid = useId();
  const members = useAmanahStore((s) => s.familyMembers);
  const letter = useAmanahStore((s) => s.familyMessage.familyLetter ?? "");
  const greeting = useAmanahStore((s) => s.familyMessage.letterGreeting ?? "");
  // Starts with a group that exists in "Familie & Kontakte"; the person can change it any time.
  const [recipient, setRecipient] = useState<LetterRecipient>(() => recipientFromContacts(members) ?? "kinder");
  const [announce, setAnnounce] = useState("");
  const phrases = LETTER_PHRASES[recipient];

  return (
    <details className="rounded-xl border border-border bg-card p-4" data-testid="letter-phrases">
      <summary className="cursor-pointer font-medium min-h-[44px] flex items-center">Formulierungshilfen (freiwillig)</summary>
      <div className="mt-3 space-y-4 text-sm">
        <p className="text-muted">
          Beispielsätze zum Übernehmen. Ein Klick fügt den Satz am Ende deines Briefs an; danach kannst du ihn frei ändern. Deine eigenen Worte sind immer die
          besten.
        </p>
        <p className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2" data-testid="letter-phrases-notice">
          {LETTER_PHRASES_NOTICE}
        </p>
        <fieldset>
          <legend className="font-medium mb-2">Für wen?</legend>
          <div className="flex flex-wrap gap-2">
            {LETTER_RECIPIENTS.map((r) => (
              <label
                key={r.id}
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3 ${recipient === r.id ? "border-primary bg-primary/10" : "border-border"}`}
              >
                <input type="radio" name={`${uid}-recipient`} value={r.id} checked={recipient === r.id} onChange={() => setRecipient(r.id)} className="h-4 w-4" />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        {onGreeting && !greeting.trim() && (
          <p data-testid="letter-greeting-suggestion">
            Anrede:{" "}
            <button type="button" className="underline text-primary min-h-[44px]" onClick={() => onGreeting(LETTER_GREETINGS[recipient])}>
              „{LETTER_GREETINGS[recipient]}“ übernehmen
            </button>
          </p>
        )}
        {LETTER_TOPICS.map((t) => (
          <section key={t.id} aria-labelledby={`${uid}-${t.id}`}>
            <h3 id={`${uid}-${t.id}`} className="font-medium mb-1.5">
              {t.label}
            </h3>
            {t.id === "dua" && (
              <p className="text-xs text-muted mb-1.5" data-testid="letter-dua-note">
                {DUA_NOTE}
              </p>
            )}
            <ul className="space-y-2">
              {phrases[t.id].map((phrase) => {
                const taken = hasPhrase(letter, phrase);
                return (
                <li key={phrase}>
                  <button
                    type="button"
                    disabled={taken}
                    className="flex w-full items-start gap-2 rounded-lg border border-border px-3 py-2 text-left hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60 disabled:hover:bg-transparent"
                    onClick={() => {
                      onTake(phrase);
                      setAnnounce("Satz übernommen. Du kannst ihn im Brief frei ändern.");
                    }}
                    data-testid="letter-phrase"
                  >
                    <Plus size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
                    <span>
                      <span className="sr-only">{taken ? "Schon im Brief: " : "Übernehmen: "}</span>
                      {phrase}
                      {taken && <span className="block text-xs text-muted">Schon im Brief</span>}
                    </span>
                  </button>
                </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="sr-only" aria-live="polite" data-testid="letter-phrase-status">
          {announce}
        </p>
      </div>
    </details>
  );
}
