import { faraidRegelwerkStatus } from "@/lib/inheritance/modellrechnung";
import { vorbereitungHinweise } from "@/lib/release/erbrecht-freigabe";
import { TestamentVorbereitung } from "./vorbereitung-client";

/**
 * Server part of the testament preparation. The farāʾiḍ rule set and calculator (src/lib/inheritance) and the
 * unreviewed legal and religious hints (src/lib/release/erbrecht-inhalte.json) stay on the server. The client
 * receives the rule-set status and, per hint, the released text or the neutral replacement (Owner 02.12.2026).
 */
export default function TestamentVorbereitungPage() {
  const regelwerk = faraidRegelwerkStatus();
  return <TestamentVorbereitung regelwerk={regelwerk} hinweise={vorbereitungHinweise({ regelwerkFreigegeben: regelwerk.freigegeben })} />;
}
