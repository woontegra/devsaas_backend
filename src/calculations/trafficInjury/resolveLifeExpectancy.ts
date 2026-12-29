import { manualLifeYears, type TrafficInjuryDraft } from "../types.js";
import { addYearsToIso } from "./dateUtils.js";
import { resolvePersonLifeExpectancy } from "../shared/resolvePersonLifeExpectancy.js";
import type { LifeExpectancyInfo } from "./types.js";

/**
 * Pasif dönem başlangıç yaşı önerisi: iş kazasında kadın 55, diğer durumlarda 60.
 * Kullanıcı yaşı ayrıca girdiyse o kullanılır.
 */
export function suggestedPassivePhaseAge(calculationType: string | undefined, gender: "male" | "female" | null | undefined): number {
  return (calculationType === "WORK_INJURY" || calculationType === "WORK_DEATH" || calculationType === "SGK_RECOURSE_INJURY" || calculationType === "SGK_RECOURSE_DEATH") &&
    gender === "female"
    ? 55
    : 60;
}

function plaintiffGenderToTrh(gender: TrafficInjuryDraft["parties"]["plaintiff"]["gender"]): "male" | "female" {
  return gender === "FEMALE" ? "female" : "male";
}

export function resolveLifeExpectancy(draft: TrafficInjuryDraft): LifeExpectancyInfo {
  const birthDate = draft.parties.plaintiff.birthDate;
  const eventDate = draft.common.eventDate;
  const gender = plaintiffGenderToTrh(draft.parties.plaintiff.gender);
  const passiveAge = draft.passivePhaseAge ?? suggestedPassivePhaseAge(draft.calculationType, gender);

  const manualYears = manualLifeYears(draft.manualLifeExpectancy);
  const resolved = resolvePersonLifeExpectancy(birthDate, eventDate, gender, { manualYears });
  const ageYears = resolved?.completedAgeYears ?? null;
  const passivePhaseStartDate = addYearsToIso(birthDate, passiveAge);

  return {
    completedAgeYears: ageYears,
    ageAtAccident: resolved?.ageAtAnchor ?? null,
    decimalLifeExpectancy: resolved?.remainingLifetime.decimalYears ?? null,
    lifeExpectancyYmd: resolved?.lifeExpectancyYmd ?? { year: 0, month: 0, day: 0 },
    probableLifeEndDate: resolved?.probableLifeEndDate ?? null,
    passivePhaseStartDate,
    ...(manualYears != null ? { manualLife: true, manualLifeSource: draft.manualLifeExpectancy?.source?.trim() ?? "" } : {}),
  };
}
