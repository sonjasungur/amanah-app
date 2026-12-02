/**
 * Client-safe messages for the locked server interfaces (AB-9, 02.12.2026). No content, only what the person can do.
 */
export function abrufMeldung(status: number): string {
  if (status === 401) return "Bitte melde dich an. Diese Auskunft gibt es nur mit einem Konto.";
  if (status === 403) return "Diese Auskunft ist derzeit gesperrt, bis sie fachlich geprüft und freigegeben ist.";
  if (status === 413) return "Die Angaben sind zu umfangreich für diese Auskunft. Bitte kürze die Notizen und versuche es erneut.";
  if (status === 429) return "Zu viele Anfragen in kurzer Zeit. Bitte warte eine Minute und versuche es dann erneut.";
  return "Die Auskunft konnte gerade nicht geladen werden. Bitte versuche es später erneut.";
}
