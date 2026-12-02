import { isInheritanceHintsEnabled } from "@/lib/flags/inheritance-hints";
import { ampelTexte } from "@/lib/release/erbrecht-freigabe";
import { TestamentErbe } from "./testament-client";

/**
 * Server part of /dashboard/testament. The keyword traffic light needs the product flag (lawyer approval) and the
 * subject-area release (religion, recht); its texts stay on the server until then (Owner 02.12.2026).
 */
export default function TestamentPage() {
  return <TestamentErbe ampel={ampelTexte({ flag: isInheritanceHintsEnabled() })} />;
}
