/**
 * R4 Erbvergleich stays locked. Two independent conditions are required before any result may reach a user:
 * 1. the server-side switch AMANAH_ERBVERGLEICH=true (never default to on), and
 * 2. a recorded review by a lawyer (German side) AND an Islamic scholar (farāʾiḍ side) in ERBVERGLEICH_PRUEFUNG.
 * Today both reviews are missing, so isErbvergleichDisplayable() is always false.
 */
export interface ErbvergleichPruefung {
  kanzlei?: { name: string; datum: string; version: string };
  fachperson?: { name: string; datum: string; version: string };
}

export const ERBVERGLEICH_PRUEFUNG: ErbvergleichPruefung = {};

export function isErbvergleichEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AMANAH_ERBVERGLEICH === "true";
}

export function isErbvergleichDisplayable(enabled: boolean, pruefung: ErbvergleichPruefung = ERBVERGLEICH_PRUEFUNG): boolean {
  const ok = (p?: { name: string; datum: string; version: string }) => Boolean(p?.name.trim() && p.datum.trim() && p.version.trim());
  return enabled && ok(pruefung.kanzlei) && ok(pruefung.fachperson);
}
