import type { FieldConfig } from "@/components/modules/module-form";
import { t, type Locale } from "@/lib/i18n/translations";

/** Structured editors (AP22 EA-11–13) shown in a step in addition to the plain fields. */
export type JanazahEditor = "notify" | "ghuslKafan" | "prayer" | "burial";

export interface JanazahSection {
  id: string;
  title: string;
  description: string;
  fields: FieldConfig[];
  editor?: JanazahEditor;
}

export function getJanazahSections(locale: string): JanazahSection[] {
  const loc = (locale || "de") as Locale;
  return [
    {
      id: "grunddaten",
      title: t(loc, "janazah.section.grunddaten.title"),
      description: t(loc, "janazah.section.grunddaten.desc"),
      fields: [
        // AP22 EA-10.1: the name for the grave marker. Storage key stays "fullName" (no data migration).
        { key: "fullName", label: t(loc, "janazah.field.fullName"), helpText: t(loc, "janazah.field.fullName.help"), type: "text", testId: "janazah-fullName" },
        {
          key: "birthDate",
          label: t(loc, "janazah.field.birthDate"),
          type: "date",
          showWhenProfileBirthDateEmpty: true,
          testId: "janazah-birthDate",
        },
        { key: "locationRegion", label: t(loc, "janazah.field.locationRegion"), type: "text", testId: "janazah-locationRegion" },
        { key: "trustedContact", label: t(loc, "janazah.field.trustedContact"), type: "text", testId: "janazah-trustedContact" },
      ],
    },
    {
      id: "benachrichtigung",
      title: t(loc, "janazah.section.benachrichtigung.title"),
      description: t(loc, "janazah.section.benachrichtigung.desc"),
      // AP22 EA-12.1 / D-08: people to notify come from "Familie & Kontakte" (editor); the old text stays as "Früher eingetragen".
      editor: "notify",
      fields: [
        // AP22 EA-12.2: merged into "preferredMosque". Shown only while an earlier entry differs from it, so no value is lost.
        { key: "mosqueCommunity", label: t(loc, "janazah.field.mosqueCommunity.legacy"), helpText: t(loc, "janazah.field.mosqueCommunity.legacyHelp"), type: "text", testId: "janazah-mosqueCommunity", showWhenLegacyDiffers: "preferredMosque" },
        { key: "preferredFuneralDirector", help: "moschee-bestatter", label: t(loc, "janazah.field.preferredFuneralDirector"), type: "text", testId: "janazah-preferredFuneralDirector" },
        { key: "additionalContacts", label: t(loc, "janazah.field.additionalContacts"), type: "textarea", testId: "janazah-additionalContacts" },
      ],
    },
    {
      // AP22 EA-11.2: Ghusl and Kafan in one place (D-20, D-21), shared with the page "Ghusl & Kafan".
      id: "ghusl-kafan",
      title: t(loc, "janazah.section.ghuslKafan.title"),
      description: t(loc, "janazah.section.ghuslKafan.desc"),
      editor: "ghuslKafan",
      fields: [],
    },
    {
      // AP22 EA-11/12/14: prayer, priority, legal school, mosque (one field) and the women of the family.
      id: "gebet",
      title: t(loc, "janazah.section.gebet.title"),
      description: t(loc, "janazah.section.gebet.desc"),
      editor: "prayer",
      fields: [],
    },
    {
      id: "beisetzung",
      title: t(loc, "janazah.section.beisetzung.title"),
      description: t(loc, "janazah.section.beisetzung.desc"),
      fields: [
        { key: "burialGermany", help: "bestattung-ort", label: t(loc, "janazah.field.burialGermany"), type: "boolean", testId: "janazah-burialGermany" },
        {
          key: "repatriation", help: "bestattung-ort",
          label: t(loc, "janazah.field.repatriation"),
          type: "select",
          options: [
            { value: "yes", label: t(loc, "janazah.field.repatriation.yes") },
            { value: "no", label: t(loc, "janazah.field.repatriation.no") },
            { value: "unsure", label: t(loc, "janazah.field.repatriation.unsure") },
          ],
          testId: "janazah-repatriation",
        },
        { key: "preferredCemetery", label: t(loc, "janazah.field.preferredCemetery"), type: "text", testId: "janazah-preferredCemetery" },
        { key: "muslimGraveyard", label: t(loc, "janazah.field.muslimGraveyard"), type: "boolean", testId: "janazah-muslimGraveyard" },
        { key: "familyGrave", label: t(loc, "janazah.field.familyGrave"), type: "text", testId: "janazah-familyGrave" },
        { key: "burialCountryNotes", label: t(loc, "janazah.field.burialCountryNotes"), type: "textarea", testId: "janazah-burialCountryNotes" },
        { key: "repatriationNotes", label: t(loc, "janazah.field.repatriationNotes"), type: "textarea", testId: "janazah-repatriationNotes" },
        { key: "documentNotes", label: t(loc, "janazah.field.documentNotes"), type: "textarea", testId: "janazah-documentNotes" },
      ],
    },
    {
      id: "persoenlich",
      title: t(loc, "janazah.section.persoenlich.title"),
      description: t(loc, "janazah.section.persoenlich.desc"),
      fields: [
        // "peopleToInclude" is chosen from contacts in the prayer step now (AP22 EA-14.2); the old text stays visible there.
        { key: "messageToFamily", label: t(loc, "janazah.field.messageToFamily"), type: "textarea", testId: "janazah-messageToFamily" },
        { key: "obligationsNotes", label: t(loc, "janazah.field.obligationsNotes"), type: "textarea", testId: "janazah-obligationsNotes" },
        { key: "debtsAmanahNotes", help: "schulden-amanah", label: t(loc, "janazah.field.debtsAmanahNotes"), type: "textarea", testId: "janazah-debtsAmanahNotes" },
        { key: "donationWishes", help: "sadaqa-jariya", label: t(loc, "janazah.field.donationWishes"), type: "textarea", testId: "janazah-donationWishes" },
        { key: "culturalExclusions", label: t(loc, "janazah.field.culturalExclusions"), type: "textarea", testId: "janazah-culturalExclusions" },
        { key: "additionalWishes", label: t(loc, "janazah.field.additionalWishes"), type: "textarea", testId: "janazah-additionalWishes" },
      ],
    },
  ];
}

export interface JanazahVisibilityContext {
  values: Record<string, unknown>;
  /** Birth date already recorded elsewhere (person profile or emergency card). */
  knownBirthDate?: string;
}

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

/**
 * Which fields a section shows (guided flow and preview alike):
 * - birthDate only while no birth date is recorded elsewhere, or when the Janazah entry itself already holds one
 *   (before AP22 the check read userProfile.birthDate, which has no input, so the field always appeared).
 * - a merged legacy field (mosqueCommunity) only while it holds a value that differs from the field it was merged into.
 */
export function visibleJanazahFields(fields: FieldConfig[], ctx: JanazahVisibilityContext): FieldConfig[] {
  return fields.filter((field) => {
    if (field.showWhenProfileBirthDateEmpty) return !filled(ctx.knownBirthDate) || filled(ctx.values[field.key]);
    if (field.showWhenLegacyDiffers) {
      const own = ctx.values[field.key];
      const target = ctx.values[field.showWhenLegacyDiffers];
      return filled(own) && String(own).trim() !== String(target ?? "").trim();
    }
    return true;
  });
}

/** Name suggestion for the grave marker from data the person already entered (EA-10.1); never written silently. */
export function graveNameSuggestion(data: { userProfile?: { name?: string }; emergencyCard?: { name?: string } }): { name: string; from: string } | null {
  const card = data.emergencyCard?.name?.trim();
  if (card) return { name: card, from: "Notfallkarte" };
  const profile = data.userProfile?.name?.trim();
  if (profile) return { name: profile, from: "Profil" };
  return null;
}

// backward-compat default (DE)
export const janazahSections: JanazahSection[] = getJanazahSections("de");
export const janazahFields: FieldConfig[] = janazahSections.flatMap((s) => s.fields);
