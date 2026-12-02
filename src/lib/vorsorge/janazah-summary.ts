import type { AmanahOrdnerData } from "@/lib/domain/types";
import type { JanazahEditor } from "@/lib/modules/janazah-sections";
import { ghuslKafanRows } from "@/lib/vorsorge/ghusl-kafan-wishes";
import { burialRows } from "@/lib/vorsorge/burial-decision";
import { centralObligationRows } from "@/lib/vorsorge/estate";
import { janazahLegacyRows, janazahNotifyRows, janazahPrayerRows, legacyJanazahEntries } from "@/lib/vorsorge/janazah-wishes";

type Data = AmanahOrdnerData;

const legacyRowsFor = (data: Data, keys: string[]): [string, string | null][] => {
  const wanted = new Set(legacyJanazahEntries(data.janazahWishes).filter((e) => keys.includes(e.key)).map((e) => `${e.label} (früher eingetragen)`));
  return janazahLegacyRows(data.janazahWishes).filter(([label]) => wanted.has(label));
};

/**
 * Rows of one structured editor of the Janazah assistant, for the preview and every printout:
 * the new structure first, old answers as "früher eingetragen". Empty rows have value null.
 */
export function janazahEditorRows(data: Data, editor: JanazahEditor): [string, string | null][] {
  switch (editor) {
    case "notify":
      return [...janazahNotifyRows(data), ...legacyRowsFor(data, ["peopleToNotify"])];
    case "ghuslKafan":
      return ghuslKafanRows(data);
    case "prayer":
      return [...janazahPrayerRows(data), ...legacyRowsFor(data, ["noUnnecessaryDelay", "janazahPrayer", "peopleToInclude"])];
    case "burial":
      return burialRows(data);
    case "personal":
      return centralObligationRows(data, ["janazahWishes"]);
  }
}
