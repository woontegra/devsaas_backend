import { addYearsToIso } from "../../trafficInjury/dateUtils.js";
import { SUPPORT_PERIOD_ASSUMPTIONS } from "./config.js";

export function childSupportExitDate(
  birthDate: string,
  gender: "male" | "female",
  probable: boolean
): string | null {
  const age = probable
    ? SUPPORT_PERIOD_ASSUMPTIONS.probableChildSupportExitAge
    : gender === "male"
      ? SUPPORT_PERIOD_ASSUMPTIONS.realMaleChildSupportExitAge
      : SUPPORT_PERIOD_ASSUMPTIONS.realFemaleChildSupportExitAge;
  return addYearsToIso(birthDate, age);
}

const CHILD_SUPPORT_AGES = new Set([18, 20, 22, 25]);

/**
 * Gerçek çocuk destek yaş sınırı: kullanıcının seçtiği yaş; yoksa öneri
 * (yükseköğrenim gören 25, yükseköğrenim görmeyen erkek 18, kız 22).
 */
export function resolveRealChildSupportAge(
  gender: "male" | "female",
  educationLevel: string | null | undefined,
  supportEndAge: number | null | undefined
): number {
  if (supportEndAge != null && CHILD_SUPPORT_AGES.has(supportEndAge)) return supportEndAge;
  if (educationLevel === "university" || educationLevel === "postgraduate") return 25;
  return gender === "male"
    ? SUPPORT_PERIOD_ASSUMPTIONS.realMaleChildSupportExitAge
    : SUPPORT_PERIOD_ASSUMPTIONS.realFemaleChildSupportExitAge;
}

export function isChildSupportActiveAtAnchor(
  birthDate: string,
  gender: "male" | "female",
  anchorDate: string,
  probable: boolean
): boolean {
  const exit = childSupportExitDate(birthDate, gender, probable);
  return exit != null && exit > anchorDate;
}
