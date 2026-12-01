"use client";

import { moduleText } from "@/lib/content/module-texts";
import { ModulePage } from "@/components/modules/module-page";
import { ContactChoice } from "@/components/vorsorge/contact-choice";
import { useAmanahStore } from "@/lib/store/use-amanah-store";
import { sadaqaFields } from "@/lib/modules/fields";

/** Fable N9 / D-07: the person who should check is chosen from "Familie & Kontakte" (name kept as text). */
function VerifierChoice() {
  const sadaqa = useAmanahStore((s) => s.sadaqaJariya);
  const updateField = useAmanahStore((s) => s.updateField);
  return (
    <div className="mb-6 max-w-md" data-testid="sadaqa-verifier">
      <ContactChoice
        label="Person, die nach dem Tod prüfen soll"
        id={sadaqa.personToVerifyId}
        name={sadaqa.personToVerify}
        onChange={({ id, name }) => {
          const current = useAmanahStore.getState().sadaqaJariya;
          const { personToVerifyId: _drop, ...rest } = current;
          void _drop;
          updateField("sadaqaJariya", id ? { ...rest, personToVerify: name, personToVerifyId: id } : { ...rest, personToVerify: name });
        }}
        testId="sadaqa-verifier-choice"
      />
    </div>
  );
}

export default function SadaqaJariyaPage() {
  return (
    <ModulePage
      help="sadaqa-jariya"
      title="Sadaqa Jariya"
      description={moduleText("sadaqa-intro")}
      section="sadaqaJariya"
      fields={sadaqaFields}
      disclaimerType="islamic"
      intro={<VerifierChoice />}
    />
  );
}
