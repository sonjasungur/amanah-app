/**
 * AP22 Welle 2 Teil B, Punkt 7: Familienbrief – Feinheiten zu EA-17.1 (Grundaufbau unverändert).
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultAmanahData } from "@/lib/domain/defaults";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { DUA_NOTE, LETTER_GREETINGS, LETTER_PHRASES, appendPhrase, recipientFromContacts } from "@/lib/family-letter/phrases";
import { LetterPhrases } from "@/components/family-letter/letter-phrases";

describe("EA-17.1 fine-tuning", () => {
  it("a sentence is never added twice; recipients start from the contacts; a salutation per recipient", () => {
    const p = LETTER_PHRASES.kinder.abschied[0];
    const once = appendPhrase("Liebe Familie,", p);
    expect(appendPhrase(once, p)).toBe(once);
    expect(recipientFromContacts([{ relationType: "elternteil" }])).toBe("eltern");
    expect(recipientFromContacts([])).toBeNull();
    expect(Object.keys(LETTER_GREETINGS)).toEqual(["ehefrau", "ehemann", "kinder", "eltern", "geschwister", "andere"]);
    expect(DUA_NOTE).toContain("keine überlieferten Bittgebete");
  });

  it("phrases already in the letter are marked; the salutation can be taken over; the no-will notice stays", () => {
    const d = structuredClone(defaultAmanahData);
    d.familyMembers = [{ id: "e1", name: "Mama", relation: "Mutter", relationType: "elternteil" }];
    d.familyMessage = { ...d.familyMessage, familyLetter: LETTER_PHRASES.eltern.abschied[0] };
    useAmanahStore.setState({ ...d, saveStatus: "idle" });
    const taken: string[] = [];
    const greetings: string[] = [];
    render(<LetterPhrases onTake={(x) => taken.push(x)} onGreeting={(g) => greetings.push(g)} />);
    expect(screen.getByTestId("letter-phrases-notice").textContent).toContain("Kein Testament");
    expect(screen.getByTestId("letter-dua-note")).toBeTruthy();
    const buttons = screen.getAllByTestId("letter-phrase") as HTMLButtonElement[];
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[0].textContent).toContain("Schon im Brief");
    act(() => {
      fireEvent.click(screen.getByText("„Meine lieben Eltern,“ übernehmen"));
    });
    expect(greetings).toEqual(["Meine lieben Eltern,"]);
  });
});
