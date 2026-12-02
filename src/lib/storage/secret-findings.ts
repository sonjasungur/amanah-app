import { create } from "zustand";
import type { SecretArt } from "@/lib/validation/secret-guard";

/**
 * Fable S4: the fields the account refused because of a secret (path and kind, never a value), and
 * where they came from. Kept apart from the folder data, so nothing of it is stored or exported.
 */
export interface SecretFindingsState {
  findings: { path: string; art?: SecretArt }[];
  set: (findings: { path: string; art?: SecretArt }[]) => void;
  clear: () => void;
}

export const useSecretFindings = create<SecretFindingsState>((set) => ({
  findings: [],
  set: (findings) => set({ findings: findings.filter((f) => f.art !== undefined) }),
  clear: () => set({ findings: [] }),
}));
