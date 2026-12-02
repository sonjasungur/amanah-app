import { NextResponse, type NextRequest } from "next/server";
import { robotsHeaderFor } from "@/lib/seo/indexing";
import { aiNotAvailableResponse, isAiApiPath, isAiBlockedByDeployment } from "@/lib/ai/production-guard";
import { isLedgerGateOpen, ledgerNotReadyResponse } from "@/lib/server/ledger-readiness";

/**
 * Next.js 16 Proxy (formerly Middleware), Node.js runtime, so the switch is read at request time.
 * Sets the X-Robots-Tag header; access control stays in the pages and API routes.
 * T-2: in production every /api/ai route answers 404 here already (the routes check it again).
 */
export function proxy(request: NextRequest) {
  // Deletion ledger on: nothing is served before the start-up reconciliation has finished (503).
  if (!isLedgerGateOpen()) return ledgerNotReadyResponse();
  if (isAiApiPath(request.nextUrl.pathname) && isAiBlockedByDeployment()) return aiNotAvailableResponse();
  const response = NextResponse.next();
  const robots = robotsHeaderFor(request.nextUrl.pathname);
  if (robots) response.headers.set("X-Robots-Tag", robots);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
