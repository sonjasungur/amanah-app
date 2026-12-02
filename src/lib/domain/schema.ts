import { sanitizeForOutput } from "@/lib/vorsorge/output-sanitize";
import type { AmanahOrdnerData } from "./types";

export const SCHEMA_VERSION = 3;

export interface AmanahExportBundle {
  schemaVersion: number;
  exportedAt: string;
  data: AmanahOrdnerData;
}

export function createExportBundle(data: AmanahOrdnerData): AmanahExportBundle {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: { ...data, schemaVersion: SCHEMA_VERSION },
  };
}

export interface EmergencyExportBundle {
  schemaVersion: number;
  exportedAt: string;
  disclaimer: string;
  data: Pick<
    AmanahOrdnerData,
    "userProfile" | "emergencyCard" | "medicalWishes" | "powerOfAttorney" | "janazahWishes" | "debtsAmanah"
  >;
}

export function createEmergencyExportBundle(data: AmanahOrdnerData): EmergencyExportBundle {
  // Owner order 01.12.2026: the emergency folder is an output for relatives, cleaned like every printout.
  // The full account export (createExportBundle) stays complete: it is the person's own data copy
  // (Art. 15/20 DSGVO) and the source for a re-import.
  data = sanitizeForOutput(data);
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    disclaimer:
      "Diese Notfallmappe dient der Orientierung und Vorbereitung. Sie ersetzt keine Rechtsberatung, ärztliche Beratung oder fachliche Prüfung durch Imam/Gelehrte.",
    data: {
      userProfile: data.userProfile,
      emergencyCard: data.emergencyCard,
      medicalWishes: data.medicalWishes,
      powerOfAttorney: data.powerOfAttorney,
      janazahWishes: data.janazahWishes,
      debtsAmanah: data.debtsAmanah,
    },
  };
}
