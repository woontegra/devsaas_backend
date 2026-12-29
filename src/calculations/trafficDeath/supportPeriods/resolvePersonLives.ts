import { manualLifeYears, type Beneficiary, type TrafficDeathDraft } from "../../types.js";
import { isValidIsoDateOnly } from "../../validationHelpers.js";
import { resolvePersonLifeExpectancy } from "../../shared/resolvePersonLifeExpectancy.js";
import { calendarSpanYmd, compareIso, minIso } from "../../trafficInjury/dateUtils.js";
import { resolveRealChildSupportAge } from "./childSupportDates.js";
import { addYearsToIso } from "../../trafficInjury/dateUtils.js";
import type { PersonLifeProfile, PersonLifeRole } from "./personLifeTypes.js";

function roleForBeneficiary(b: Beneficiary): PersonLifeRole {
  switch (b.relation) {
    case "spouse":
      return "SPOUSE";
    case "mother":
      return "MOTHER";
    case "father":
      return "FATHER";
    case "child":
      return "CHILD";
    default:
      return "OTHER_ADULT";
  }
}

function personLabel(b: Beneficiary | { fullName?: string; relation: string }): string {
  const name = "fullName" in b && b.fullName?.trim() ? b.fullName.trim() : b.relation;
  return name;
}

/** effectiveSupportEndDate = min(ownEnds..., deceasedProbableLifeEndDate) */
function capWithDeceasedLifeEnd(
  ownEffective: string | null | undefined,
  deceasedProbableLifeEndDate: string | null
): string | null {
  if (!ownEffective) return null;
  if (!deceasedProbableLifeEndDate) return ownEffective;
  return minIso(ownEffective, deceasedProbableLifeEndDate);
}

export function resolveTrafficDeathPersonLives(
  draft: TrafficDeathDraft,
  anchorDate: string
): { profiles: PersonLifeProfile[]; errors: string[] } {
  const errors: string[] = [];
  const profiles: PersonLifeProfile[] = [];

  const deceased = draft.deceased;
  const accidentDate = draft.common?.eventDate?.trim() ?? "";
  let deceasedProbableLifeEndDate: string | null = null;

  if (!isValidIsoDateOnly(deceased.birthDate)) {
    errors.push("Müteveffa doğum tarihi geçersiz veya eksik.");
  } else if (deceased.gender !== "male" && deceased.gender !== "female") {
    errors.push("Müteveffa cinsiyeti geçersiz veya eksik.");
  } else {
    const dManual = manualLifeYears(deceased.manualLifeExpectancy);
    const le = resolvePersonLifeExpectancy(deceased.birthDate, anchorDate, deceased.gender, {
      dateAddMode: "actuarial30",
      manualYears: dManual,
    });
    if (!le) {
      errors.push("Müteveffa bakiye ömür hesaplanamadı.");
    } else {
      deceasedProbableLifeEndDate = le.probableLifeEndDate;
      profiles.push({
        personId: "deceased",
        role: "DECEASED",
        birthDate: deceased.birthDate,
        ageAtAccident: calendarSpanYmd(deceased.birthDate, accidentDate),
        gender: deceased.gender,
        remainingLifetime: le.remainingLifetime,
        probableLifeEndDate: le.probableLifeEndDate,
        effectiveSupportEndDate: le.probableLifeEndDate,
        ...(dManual != null ? { manualLife: true, manualLifeSource: deceased.manualLifeExpectancy?.source?.trim() ?? "" } : {}),
      });
    }
  }

  for (const b of draft.beneficiaries) {
    const label = personLabel(b);
    if (!isValidIsoDateOnly(b.birthDate)) {
      errors.push(`${label}: doğum tarihi geçersiz veya eksik.`);
      continue;
    }
    if (b.gender !== "male" && b.gender !== "female") {
      errors.push(`${label}: cinsiyet geçersiz veya eksik.`);
      continue;
    }

    const role = roleForBeneficiary(b);
    // Kazadan sonra doğan çocuk: bakiye ömür doğum tarihinden (0 yaş) bulunur, pay hesabına doğumda girer.
    const bornAfterAnchor = role === "CHILD" && compareIso(b.birthDate, anchorDate) > 0;
    const bManual = manualLifeYears(b.manualLifeExpectancy);
    const le = resolvePersonLifeExpectancy(b.birthDate, bornAfterAnchor ? b.birthDate : anchorDate, b.gender, {
      dateAddMode: "actuarial30",
      manualYears: bManual,
    });
    if (!le) {
      errors.push(`${label}: bakiye ömür hesaplanamadı.`);
      continue;
    }

    const profile: PersonLifeProfile = {
      personId: b.id,
      role,
      birthDate: b.birthDate,
      ...(bornAfterAnchor ? { bornAfterAnchor: true } : {}),
      ageAtAccident: bornAfterAnchor ? { years: 0, months: 0, days: 0 } : calendarSpanYmd(b.birthDate, accidentDate),
      gender: b.gender,
      remainingLifetime: le.remainingLifetime,
      probableLifeEndDate: le.probableLifeEndDate,
      ...(bManual != null ? { manualLife: true, manualLifeSource: b.manualLifeExpectancy?.source?.trim() ?? "" } : {}),
    };

    if (role === "CHILD") {
      const supportEnd = addYearsToIso(
        b.birthDate,
        resolveRealChildSupportAge(b.gender, b.childEducationLevel, b.supportEndAge)
      );
      profile.supportEndDate = supportEnd;
      const activeAtAnchor = supportEnd != null && compareIso(supportEnd, anchorDate) > 0;
      profile.supportActiveAtAnchor = activeAtAnchor;

      if (activeAtAnchor && supportEnd) {
        let effective = supportEnd;
        if (le.probableLifeEndDate && compareIso(le.probableLifeEndDate, supportEnd) < 0) {
          effective = le.probableLifeEndDate;
        }
        profile.effectiveSupportEndDate = capWithDeceasedLifeEnd(
          effective,
          deceasedProbableLifeEndDate
        );
      } else {
        profile.effectiveSupportEndDate = null;
      }
    } else if (role === "SPOUSE") {
      let effective = le.probableLifeEndDate;
      if (b.remarried === true && isValidIsoDateOnly(b.remarriageDate) && effective) {
        effective = minIso(effective, b.remarriageDate!.trim());
      } else if (b.remarried === true && isValidIsoDateOnly(b.remarriageDate)) {
        effective = b.remarriageDate!.trim();
      }
      profile.supportEndDate = le.probableLifeEndDate;
      profile.effectiveSupportEndDate = capWithDeceasedLifeEnd(
        effective,
        deceasedProbableLifeEndDate
      );
    } else {
      profile.supportEndDate = le.probableLifeEndDate;
      profile.effectiveSupportEndDate = capWithDeceasedLifeEnd(
        le.probableLifeEndDate,
        deceasedProbableLifeEndDate
      );
    }

    // Kazadan sonra vefat: kişi vefat tarihinde destekten (paydan) çıkar.
    const died = b.deathDate?.trim();
    if (died && isValidIsoDateOnly(died) && compareIso(died, accidentDate) > 0 && profile.effectiveSupportEndDate) {
      profile.effectiveSupportEndDate = minIso(profile.effectiveSupportEndDate, died);
    }
    // Çocuk kazadan sonra evlendiyse evlenme tarihinde destekten (paydan) çıkar.
    const married = b.relation === "child" && b.marriedAfterEvent === true ? b.marriageDate?.trim() : "";
    if (married && isValidIsoDateOnly(married) && compareIso(married, accidentDate) > 0 && profile.effectiveSupportEndDate) {
      profile.effectiveSupportEndDate = minIso(profile.effectiveSupportEndDate, married);
    }

    profiles.push(profile);
  }

  return { profiles, errors };
}
