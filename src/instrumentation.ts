export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // T-2: no AI processing of customer data in production; refuses the start before any request.
    const { enforceNoAiInProduction } = await import("@/lib/server/ai-production-gate");
    enforceNoAiInProduction();
    const { enforceDeletionLedger } = await import("@/lib/server/deletion-gate");
    try {
      await enforceDeletionLedger();
    } catch (error) {
      // Stops the server before it answers a single request. Logs the code only.
      const code = error instanceof Error ? error.message : "unknown";
      console.error(`[deletion-ledger] start refused: ${code}`);
      process.exit(1);
    }
    const { logKeyReferenceAtStart } = await import("@/lib/server/key-reference-start");
    await logKeyReferenceAtStart();
    const { startHistoryPurge } = await import("@/lib/server/history-purge");
    startHistoryPurge();
  }
}
