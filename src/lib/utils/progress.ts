import type { AmanahOrdnerData, InheritanceProfile, ModuleId } from "@/lib/types";
import {
  calculateProgress,
  getAllModuleProgress,
  getCriticalMissing,
  getModuleProgress,
  getRecommendedNextStep,
  type ModuleProgress,
} from "@/lib/domain/validation";

export {
  calculateProgress,
  getAllModuleProgress,
  getCriticalMissing,
  getModuleProgress,
  getRecommendedNextStep,
  type ModuleProgress,
};

export type { AmanahOrdnerData, InheritanceProfile, ModuleId };
