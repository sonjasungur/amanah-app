import { ampelFreigegeben } from "@/lib/release/erbrecht-ampel";
import { TestamentErbe } from "./testament-client";

/**
 * Server part of /dashboard/testament. The keyword traffic light needs the product flag (lawyer approval) and the
 * release of its texts; its rules and texts stay on the server (POST /api/testament/ampel; Owner 02.12.2026, AB-5).
 */
export default function TestamentPage() {
  return <TestamentErbe ampelFreigegeben={ampelFreigegeben()} />;
}
