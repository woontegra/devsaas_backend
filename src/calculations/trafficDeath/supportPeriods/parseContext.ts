import type { DeceasedChildEducationLevel, TrafficDeathDraft } from "../../types.js";
import { isValidIsoDateOnly } from "../../validationHelpers.js";
import { resolveBeneficiaryClaimantStatus } from "../../beneficiaryClaimantStatus.js";
import { addYearsToIso, compareIso } from "../../trafficInjury/dateUtils.js";
import {
  DECEASED_KEY,
  PROBABLE_CHILD_1_KEY,
  PROBABLE_CHILD_2_KEY,
  probableChildLabel,
  PROBABLE_SPOUSE_KEY,
} from "./config.js";
import type { ParsedSupportContext, ProbableFamilyPlan } from "./types.js";
import type { PersonLifeProfile } from "./personLifeTypes.js";
import { resolveTrafficDeathPersonLives } from "./resolvePersonLives.js";
import { spouseReplacement } from "./timeline.js";

export { childSupportExitDate } from "./childSupportDates.js";

/** Müteveffa kaza tarihinde 18 yaşından küçük mü? (Kaza tarihi yoksa ölüm tarihi.) */
export function isDeceasedUnder18AtEvent(draft: TrafficDeathDraft): boolean {
  const birth = draft.deceased.birthDate?.trim() ?? "";
  const event = draft.common.eventDate?.trim() || draft.deceased.deathDate?.trim() || "";
  if (!isValidIsoDateOnly(birth) || !isValidIsoDateOnly(event)) return false;
  const age18 = addYearsToIso(birth, 18);
  return age18 != null && compareIso(age18, event) > 0;
}

/** "18 yaşından başlat" seçiliyse desteğin başladığı tarih (18. doğum günü); değilse null. */
export function resolveSupportStartAt18(draft: TrafficDeathDraft): string | null {
  if (draft.educationExpenseDeduction?.supportStartAt18 !== true) return null;
  if (!isDeceasedUnder18AtEvent(draft)) return null;
  return addYearsToIso(draft.deceased.birthDate?.trim() ?? "", 18);
}

/** "Yetiştirme gideri düşülmesin" seçili ve müteveffa kaza tarihinde 18 yaşından küçük mü? */
export function isRearingDeductionSkipped(draft: TrafficDeathDraft): boolean {
  return draft.educationExpenseDeduction?.skipRearingDeduction === true && isDeceasedUnder18AtEvent(draft);
}

export function resolveRearingEndAge(
  education: DeceasedChildEducationLevel | null | undefined
): number | null {
  if (!education) return null;
  if (education === "not_in_education" || education === "graduate") return 18;
  if (education === "other") return null;
  return 25;
}

const SCHOOL_LEVELS = new Set<DeceasedChildEducationLevel>([
  "preschool",
  "primary",
  "middle",
  "high",
  "university",
  "postgraduate",
]);

/** Okula giden müteveffa: öğrenim bitişi kullanıcının girdiği tarihtir (25 yaş varsayımı kaldırıldı). */
export function isSchoolEducationLevel(education: DeceasedChildEducationLevel | null | undefined): boolean {
  return education != null && SCHOOL_LEVELS.has(education);
}

/**
 * Yetiştirme (öğrenim) dönemi sonu:
 * - okula gidiyorsa: "Öğrenimin bitirileceği tarih"
 * - mezun / öğrenim görmüyor: 18 yaş
 * - diğer (özel bakıma muhtaç): yok
 */
export function resolveRearingEndDate(
  education: DeceasedChildEducationLevel | null | undefined,
  birthDate: string,
  educationEndDate: string | null | undefined
): string | null {
  if (!education) return null;
  if (isSchoolEducationLevel(education)) {
    const d = educationEndDate?.trim() ?? "";
    return isValidIsoDateOnly(d) ? d : null;
  }
  // Mezun / öğrenim görmüyor: öğrenimi devam etmediği için tarih sorulmaz; 18 yaş.
  const age = resolveRearingEndAge(education);
  return age != null ? addYearsToIso(birthDate, age) : null;
}

/**
 * Askerlik dönemi (yalnız askerliğini yapmamış erkek):
 * öğrenim bitişi (yoksa ölüm tarihi) + ara yıl → o tarihten itibaren ilk 1 Ocak başlar;
 * 12 ay: 1 Ocak – 31 Aralık, 6 ay: 1 Ocak – 30 Haziran. Bu dönemde hesap yapılmaz.
 */
export function resolveMilitaryPeriod(
  baseDate: string,
  gapYears: number,
  durationMonths: 6 | 12
): { startDate: string; endExclusive: string } | null {
  const earliest = addYearsToIso(baseDate, gapYears);
  if (!earliest) return null;
  const year = parseInt(earliest.slice(0, 4), 10);
  const startYear = earliest.slice(5) === "01-01" ? year : year + 1;
  return {
    startDate: `${startYear}-01-01`,
    endExclusive: durationMonths === 12 ? `${startYear + 1}-01-01` : `${startYear}-07-01`,
  };
}

function hasRealChildrenInDraft(draft: TrafficDeathDraft): boolean {
  const family = draft.deceasedFamilyInfo;
  if (family?.hasChildren === true) {
    if ((family.children?.length ?? 0) > 0) return true;
    if (draft.beneficiaries.some((b) => b.relation === "child")) return true;
  }
  return draft.beneficiaries.some((b) => b.relation === "child");
}

function hasRealSpouseInDraft(draft: TrafficDeathDraft): boolean {
  return draft.beneficiaries.some((b) => b.relation === "spouse");
}

function realChildCountInDraft(draft: TrafficDeathDraft): number {
  const family = draft.deceasedFamilyInfo;
  const familyCount = family?.hasChildren === true ? family.children?.length ?? 0 : 0;
  const beneficiaryCount = draft.beneficiaries.filter((b) => b.relation === "child").length;
  return Math.max(familyCount, beneficiaryCount);
}

/**
 * Farazi aile kuralları:
 * - Bekar, çocuksuz: muhtemel eş + 2 farazi çocuk (askerlik/öğrenim akışı).
 * - Evli, çocuksuz: ölümden 2 yıl sonra 1. farazi çocuk, 2 yıl sonra 2. farazi çocuk.
 * - Evli, 1 çocuklu (seçimlik): ölümden 2 yıl sonra farazi 2. çocuk.
 * - Dul, çocuksuz: ölümden 2 yıl sonra yeniden evlenme + 1 veya 2 farazi çocuk (seçim).
 * - Dul, 1 çocuklu (seçimlik): yeniden evlenme + farazi 2. çocuk.
 * - Dul, 2+ çocuklu (seçimlik): yeniden evlenme; farazi çocuk eklenmez.
 */
export function resolveProbableFamilyPlan(draft: TrafficDeathDraft): ProbableFamilyPlan | null {
  const family = draft.deceasedFamilyInfo;
  // Kullanıcı farazi aile kurallarını kapattıysa yalnızca girilen kişilerle hesap yapılır.
  if (family?.probableFamilyDisabled === true) return null;
  const childCount = realChildCountInDraft(draft);
  const married = hasRealSpouseInDraft(draft) || family?.maritalStatus === "MARRIED";
  const widowed = !married && family?.maritalStatus === "DIVORCED";
  const extra = family?.probableExtraChild === true;

  if (married) {
    if (childCount === 0) {
      return { mode: "FROM_DEATH", marriage: false, childKeys: [PROBABLE_CHILD_1_KEY, PROBABLE_CHILD_2_KEY] };
    }
    if (childCount === 1 && extra) {
      return { mode: "FROM_DEATH", marriage: false, childKeys: [PROBABLE_CHILD_2_KEY] };
    }
    return null;
  }
  if (widowed) {
    if (childCount === 0) {
      const keys =
        family?.widowProbableChildCount === 1
          ? [PROBABLE_CHILD_1_KEY]
          : [PROBABLE_CHILD_1_KEY, PROBABLE_CHILD_2_KEY];
      return { mode: "FROM_DEATH", marriage: true, childKeys: keys };
    }
    if (childCount === 1 && extra) {
      return { mode: "FROM_DEATH", marriage: true, childKeys: [PROBABLE_CHILD_2_KEY] };
    }
    if (childCount >= 2 && family?.widowRemarriage === true) {
      return { mode: "FROM_DEATH", marriage: true, childKeys: [] };
    }
    return null;
  }
  if (childCount === 0) {
    return { mode: "SINGLE_FULL", marriage: true, childKeys: [PROBABLE_CHILD_1_KEY, PROBABLE_CHILD_2_KEY] };
  }
  return null;
}

function findProfile(profiles: PersonLifeProfile[], personId: string): PersonLifeProfile | undefined {
  return profiles.find((p) => p.personId === personId);
}

export function parseSupportContext(draft: TrafficDeathDraft): {
  context: ParsedSupportContext | null;
  personLives: PersonLifeProfile[];
  errors: string[];
} {
  const errors: string[] = [];
  const deathDate = draft.deceased.deathDate?.trim();
  const calculationDate = draft.common.calculationDate?.trim();
  const birthDate = draft.deceased.birthDate?.trim();

  if (!isValidIsoDateOnly(deathDate)) errors.push("Müteveffa ölüm tarihi geçersiz.");
  if (!isValidIsoDateOnly(calculationDate)) errors.push("Hesap tarihi geçersiz.");
  if (!isValidIsoDateOnly(birthDate)) errors.push("Müteveffa doğum tarihi geçersiz.");
  if (errors.length) return { context: null, personLives: [], errors };

  const family = draft.deceasedFamilyInfo;
  const education = family?.educationStatus ?? null;
  if (isSchoolEducationLevel(education) && !isValidIsoDateOnly(draft.educationExpenseDeduction?.educationEndDate?.trim())) {
    errors.push("Öğrenimin bitirileceği tarih girilmelidir.");
  }
  const rearingEndDate = resolveRearingEndDate(education, birthDate!, draft.educationExpenseDeduction?.educationEndDate);
  const isChildAtDeath = rearingEndDate != null && compareIso(rearingEndDate, deathDate!) > 0;

  const supportStartDate = resolveSupportStartAt18(draft);

  const hasRealChildren = hasRealChildrenInDraft(draft);
  const hasRealSpouse = hasRealSpouseInDraft(draft);
  const probableFamily = resolveProbableFamilyPlan(draft);
  const generateProbableFamily = probableFamily != null;

  // Askerliğini yapmış ise hesapta yer almaz. Yapmamış ise dönem programca yerleştirilir.
  let militaryStartDate: string | null = null;
  let militaryEndExclusive: string | null = null;
  let militaryDurationMonths: 6 | 12 | null = null;
  if (draft.deceased.gender === "male" && family?.militaryStatus === "NOT_COMPLETED") {
    militaryDurationMonths = family.militaryServiceDurationMonths === 6 ? 6 : 12;
    const gapYears = family.militaryGapYears === 2 ? 2 : 1;
    const base = isChildAtDeath && rearingEndDate ? rearingEndDate : deathDate!;
    const military = resolveMilitaryPeriod(base, gapYears, militaryDurationMonths);
    if (military) {
      militaryStartDate = military.startDate;
      militaryEndExclusive = military.endExclusive;
    }
  }

  // Eş davacı da olsa dava dışı da olsa pay ve destek süresi kurallarına aynı şekilde girer.
  const spouse =
    draft.beneficiaries.find(
      (b) => b.relation === "spouse" && resolveBeneficiaryClaimantStatus(b) === "PLAINTIFF"
    ) ?? draft.beneficiaries.find((b) => b.relation === "spouse");
  if (spouse?.remarried === true && !isValidIsoDateOnly(spouse.remarriageDate)) {
    errors.push("Eş için yeniden evlenme tarihi zorunludur.");
  }

  const { profiles: personLives, errors: lifeErrors } = resolveTrafficDeathPersonLives(
    draft,
    deathDate!
  );
  errors.push(...lifeErrors);

  const deceasedProfile = findProfile(personLives, "deceased");
  const deceasedProbableLifeEndDate = deceasedProfile?.probableLifeEndDate ?? null;

  let realSpouse: ParsedSupportContext["realSpouse"] = null;
  if (spouse) {
    const profile = findProfile(personLives, spouse.id);
    if (profile) {
      realSpouse = {
        beneficiaryId: spouse.id,
        remarried: spouse.remarried === true,
        remarriageDate: spouse.remarriageDate?.trim() || null,
        probableLifeEndDate: profile.probableLifeEndDate,
        effectiveSupportEndDate: profile.effectiveSupportEndDate ?? null,
      };
    }
  }

  const realChildren = draft.beneficiaries
    .filter((b) => b.relation === "child")
    .map((b) => {
      const profile = findProfile(personLives, b.id);
      return {
        key: b.id,
        beneficiaryId: b.id,
        birthDate: b.birthDate,
        gender: b.gender as "male" | "female",
        supportEndDate: profile?.supportEndDate ?? null,
        effectiveSupportEndDate: profile?.effectiveSupportEndDate ?? null,
        supportActiveAtDeath: profile?.supportActiveAtAnchor ?? false,
        ...(profile?.bornAfterAnchor ? { bornAfterDeath: true } : {}),
      };
    });

  const mother = draft.beneficiaries.find((b) => b.relation === "mother");
  const father = draft.beneficiaries.find((b) => b.relation === "father");

  let realMother: ParsedSupportContext["realMother"] = null;
  if (mother) {
    const profile = findProfile(personLives, mother.id);
    if (profile?.probableLifeEndDate) {
      realMother = {
        key: mother.id,
        beneficiaryId: mother.id,
        birthDate: mother.birthDate,
        probableLifeEndDate: profile.probableLifeEndDate,
        supportEndDate: profile.effectiveSupportEndDate ?? profile.probableLifeEndDate,
      };
    }
  }

  let realFather: ParsedSupportContext["realFather"] = null;
  if (father) {
    const profile = findProfile(personLives, father.id);
    if (profile?.probableLifeEndDate) {
      realFather = {
        key: father.id,
        beneficiaryId: father.id,
        birthDate: father.birthDate,
        probableLifeEndDate: profile.probableLifeEndDate,
        supportEndDate: profile.effectiveSupportEndDate ?? profile.probableLifeEndDate,
      };
    }
  }

  if (errors.length) return { context: null, personLives, errors };

  if (!deceasedProbableLifeEndDate) {
    errors.push("Müteveffa muhtemel yaşam sonu hesaplanamadı.");
    return { context: null, personLives, errors };
  }

  return {
    context: {
      deathDate: deathDate!,
      calculationDate: calculationDate!,
      deceasedBirthDate: birthDate!,
      deceasedGender: draft.deceased.gender,
      deceasedEducation: education,
      deceasedProbableLifeEndDate,
      hasRealChildren,
      hasRealSpouse,
      generateProbableFamily,
      probableFamily,
      probableSpouseAfterExit:
        draft.deceasedFamilyInfo?.probableSpouseAfterExit === true && draft.deceasedFamilyInfo?.probableFamilyDisabled !== true,
      probableSpouseAfterExitChildCount: Math.max(0, Math.min(2, draft.deceasedFamilyInfo?.probableSpouseAfterExitChildCount ?? 0)),
      probableMarriageAge: (() => {
        const a = draft.deceasedFamilyInfo?.probableMarriageAge;
        return typeof a === "number" && Number.isInteger(a) && a >= 18 && a <= 40 ? a : null;
      })(),
      militaryStartDate,
      militaryEndExclusive,
      militaryDurationMonths,
      rearingEndDate,
      isChildAtDeath,
      supportStartDate:
        supportStartDate && compareIso(supportStartDate, deathDate!) > 0 ? supportStartDate : null,
      realSpouse,
      realChildren,
      realMother,
      realFather,
      personLives,
    },
    personLives,
    errors: [],
  };
}

export function buildFactorRegistry(ctx: ParsedSupportContext): Map<string, { kind: string; label: string }> {
  const map = new Map<string, { kind: string; label: string }>();
  map.set(DECEASED_KEY, { kind: "DECEASED", label: "MÜTEVEFFA" });
  if (ctx.realSpouse) {
    map.set(ctx.realSpouse.beneficiaryId, { kind: "REAL_SPOUSE", label: "EŞ" });
  }
  for (const c of ctx.realChildren) {
    map.set(c.key, { kind: "REAL_CHILD", label: "ÇOCUK" });
  }
  if (ctx.realMother) map.set(ctx.realMother.key, { kind: "REAL_MOTHER", label: "ANNE" });
  if (ctx.realFather) map.set(ctx.realFather.key, { kind: "REAL_FATHER", label: "BABA" });
  const plan = ctx.probableFamily;
  const replacement = spouseReplacement(ctx);
  if (replacement) {
    map.set(PROBABLE_SPOUSE_KEY, { kind: "PROBABLE_SPOUSE", label: "MUHTEMEL EŞ" });
    for (const key of replacement.extraKeys) map.set(key, { kind: "PROBABLE_CHILD", label: probableChildLabel(key) });
  }
  if (plan) {
    if (plan.marriage) map.set(PROBABLE_SPOUSE_KEY, { kind: "PROBABLE_SPOUSE", label: "MUHTEMEL EŞ" });
    if (plan.childKeys.includes(PROBABLE_CHILD_1_KEY)) {
      map.set(PROBABLE_CHILD_1_KEY, { kind: "PROBABLE_CHILD", label: "FARAZİ ÇOCUK 1" });
    }
    if (plan.childKeys.includes(PROBABLE_CHILD_2_KEY)) {
      map.set(PROBABLE_CHILD_2_KEY, { kind: "PROBABLE_CHILD", label: "FARAZİ ÇOCUK 2" });
    }
  }
  return map;
}
