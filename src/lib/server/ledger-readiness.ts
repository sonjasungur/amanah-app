/**
 * Readiness gate (owner order 01.12.2026): with the deletion ledger switched on, nothing that touches personal
 * data is served before the start-up reconciliation has finished — the proxy answers 503 until then, and again
 * after a failed periodic reconciliation. Kept on globalThis so the proxy and the instrumentation share it.
 */
declare global {
  var __amanahLedgerGate: "open" | "closed" | undefined;
}

export function isLedgerGateRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AMANAH_DELETION_LEDGER === "required";
}

export function openLedgerGate(): void {
  globalThis.__amanahLedgerGate = "open";
}

export function closeLedgerGate(): void {
  globalThis.__amanahLedgerGate = "closed";
}

/** True when requests may be served. Without the ledger there is nothing to wait for. */
export function isLedgerGateOpen(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isLedgerGateRequired(env)) return true;
  return globalThis.__amanahLedgerGate === "open";
}

export function ledgerNotReadyResponse(): Response {
  return Response.json(
    { error: "Wartung: Der Dienst startet gerade. Bitte gleich noch einmal versuchen." },
    { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } },
  );
}
