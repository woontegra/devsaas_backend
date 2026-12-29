import type {
  CalculationValidateResponse,
  TrafficDeathDraft,
  ValidationIssue,
} from "./types.js";
import { CALCULATION_SCHEMA_VERSION } from "./types.js";
import {
  isObject,
  isValidIsoDateOnly,
  isInRange,
  pushError,
  pushWarning,
  sectionOk,
  validateCommonDates,
  validateNonNegativeAmounts,
  validateNonNegativeNumberField,
  validateOptionalIsoDate,
  parseIsoDate,
} from "./validationHelpers.js";
import { validateAccidentIncome } from "./validateAccidentIncome.js";
import { isSchoolEducationLevel } from "./trafficDeath/supportPeriods/parseContext.js";
import {
  usesLegacyNonWorkingIncome,
  isTrafficDeathIncomeSectionComplete,
  resolveTrafficDeathEffectiveNetIncome,
} from "./trafficDeathIncomeUtils.js";
import {
  countBeneficiariesByClaimantStatus,
} from "./beneficiaryClaimantStatus.js";
import {
  coerceResponsibleParties,
  isTrafficDeathFaultSumComplete,
  resolveClaimantOwnFault,
  trafficDeathFaultSum,
} from "./trafficDeathFaultRates.js";
import { getNetMinWageForDate } from "../data/netMinWage.js";
import { validateSgkRecourseBlock } from "./sgkRecourse.js";
import { validateGuaranteeRecourseBlock } from "./guaranteeRecourse.js";
import { docsNeedingFault, validateCapitalValueDocuments, validateInsurancePayments, validatePsdSettings } from "./validateTrafficInjury.js";

const RESPONSIBLE_NAME: Record<string, string> = {
  INDIVIDUAL_DRIVER: "Gerçek kişi şoför",
  INDIVIDUAL_VEHICLE_OWNER: "Gerçek kişi araç sahibi",
  CORPORATE_VEHICLE_OWNER: "Tüzel kişi araç sahibi",
  EMPLOYER: "İşveren",
  SUBCONTRACTOR: "Alt işveren / taşeron",
  EMPLOYER_REPRESENTATIVE: "İşveren yetkilisi / diğer",
};

function zmtsRowHasContent(row: NonNullable<TrafficDeathDraft["zmtsPayments"]>[number]): boolean {
  return (
    Boolean(row.paymentDate?.trim()) ||
    (row.paymentAmount ?? 0) !== 0 ||
    (row.liabilityLimit ?? 0) !== 0 ||
    (row.accidentLimit ?? 0) !== 0 ||
    Boolean(row.claimantId?.trim()) ||
    row.garameEnabled === true
  );
}

function garamePersonHasContent(row: {
  paymentDate?: string;
  paymentAmount?: number;
  liabilityLimit?: number;
  accidentLimit?: number;
}): boolean {
  return (
    Boolean(row.paymentDate?.trim()) ||
    (row.paymentAmount ?? 0) !== 0 ||
    (row.liabilityLimit ?? 0) !== 0 ||
    (row.accidentLimit ?? 0) !== 0
  );
}

function validateDeathGaramePeople(
  errors: ValidationIssue[],
  rows: NonNullable<TrafficDeathDraft["zmtsPayments"]>,
  fieldPrefix: "zmtsPayments" | "cascoPayments" | "workInsurerPayments",
  known: Set<string>,
  calculationDate: string | undefined
): void {
  rows.forEach((row, i) => {
    if (row.garameEnabled !== true) return;
    (row.deathGarameRows ?? []).forEach((person, j) => {
      if (!garamePersonHasContent(person)) return;
      const field = `${fieldPrefix}[${i}].deathGarameRows[${j}]`;
      if (!person.claimantId || !known.has(person.claimantId)) {
        pushError(
          errors,
          `${field}.claimantId`,
          "INVALID_REFERENCE",
          "Garame satırındaki hak sahibi artık listede yok."
        );
      }
      validateNonNegativeNumberField(errors, person.paymentAmount, `${field}.paymentAmount`, "Ödeme miktarı");
      validateNonNegativeNumberField(errors, person.liabilityLimit, `${field}.liabilityLimit`, "Kişi başı limit");
      validateNonNegativeNumberField(errors, person.accidentLimit, `${field}.accidentLimit`, "Kaza başı limit");
      validateOptionalIsoDate(errors, person.paymentDate, `${field}.paymentDate`, "Ödeme tarihi");
      if ((person.paymentAmount ?? 0) > 0 && !person.paymentDate?.trim()) {
        pushError(errors, `${field}.paymentDate`, "REQUIRED", "Ödeme tarihi girilmelidir.");
      }
      validatePaymentDateNotAfterCalculation(errors, person.paymentDate, calculationDate, `${field}.paymentDate`);
    });
  });
}

function validatePaymentDateNotAfterCalculation(
  errors: ValidationIssue[],
  paymentDate: string | undefined,
  calculationDate: string | undefined,
  field: string
): void {
  const date = paymentDate?.trim() ?? "";
  const calc = calculationDate?.trim() ?? "";
  if (!date || !calc || !isValidIsoDateOnly(date) || !isValidIsoDateOnly(calc)) return;
  if (date > calc) {
    pushError(errors, field, "INVALID_DATE_ORDER", "Ödeme tarihi hesap tarihinden sonra olamaz.");
  }
}

function validateDeathZmtsClaimants(errors: ValidationIssue[], draft: TrafficDeathDraft): void {
  const known = new Set((draft.beneficiaries ?? []).map((b) => b.id));
  const plaintiffs = new Set(
    (draft.beneficiaries ?? []).filter((b) => b.claimantStatus !== "OUT_OF_CASE").map((b) => b.id)
  );
  const calculationDate = draft.common?.calculationDate;
  validateDeathGaramePeople(errors, draft.zmtsPayments ?? [], "zmtsPayments", known, calculationDate);
  validateDeathGaramePeople(errors, draft.cascoPayments ?? [], "cascoPayments", known, calculationDate);
  validateDeathGaramePeople(errors, draft.workInsurerPayments ?? [], "workInsurerPayments", known, calculationDate);
  const checkParentClaimant = (
    rows: NonNullable<TrafficDeathDraft["zmtsPayments"]>,
    fieldPrefix: "zmtsPayments" | "cascoPayments" | "workInsurerPayments"
  ) => {
    rows.forEach((row, i) => {
      if (row.garameEnabled === true) return;
      if (!zmtsRowHasContent(row)) return;
      validatePaymentDateNotAfterCalculation(
        errors,
        row.paymentDate,
        calculationDate,
        `${fieldPrefix}[${i}].paymentDate`
      );
      const claimantId = row.claimantId?.trim() ?? "";
      if (!claimantId) {
        pushError(errors, `${fieldPrefix}[${i}].claimantId`, "REQUIRED", "Ödemenin yapıldığı hak sahibini seçin.");
        return;
      }
      if (!plaintiffs.has(claimantId)) {
        pushError(
          errors,
          `${fieldPrefix}[${i}].claimantId`,
          "INVALID_REFERENCE",
          "Seçilen hak sahibi artık davacı değil. Ödemenin yapıldığı hak sahibini yeniden seçin."
        );
      }
    });
  };
  checkParentClaimant(draft.zmtsPayments ?? [], "zmtsPayments");
  checkParentClaimant(draft.cascoPayments ?? [], "cascoPayments");
  checkParentClaimant(draft.workInsurerPayments ?? [], "workInsurerPayments");
}

function validateTrafficDeathFaultRates(
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
  draft: TrafficDeathDraft
): void {
  const deceasedFault = draft.deceasedFaultRate ?? 0;
  if (typeof deceasedFault !== "number" || Number.isNaN(deceasedFault)) {
    pushError(errors, "deceasedFaultRate", "INVALID_NUMBER", "Kusur oranı sayı olmalıdır.");
  } else if (!isInRange(deceasedFault, 0, 100)) {
    pushError(errors, "deceasedFaultRate", "OUT_OF_RANGE", "Kusur oranı 0 ile 100 arasında olmalıdır.");
  }

  const parties = coerceResponsibleParties(draft.responsibleParties);
  for (const party of parties) {
    const field = `responsibleParties.${party.id}.faultRatio`;
    if (typeof party.faultRatio !== "number" || Number.isNaN(party.faultRatio)) {
      pushError(errors, field, "INVALID_NUMBER", "Kusur oranı sayı olmalıdır.");
    } else if (!isInRange(party.faultRatio, 0, 100)) {
      pushError(errors, field, "OUT_OF_RANGE", "Kusur oranı 0 ile 100 arasında olmalıdır.");
    }
  }

  const external = draft.externalFaultRate ?? 0;
  if (typeof external !== "number" || Number.isNaN(external)) {
    pushError(errors, "externalFaultRate", "INVALID_NUMBER", "Dava dışı kusur oranı sayı olmalıdır.");
  } else if (!isInRange(external, 0, 100)) {
    pushError(errors, "externalFaultRate", "OUT_OF_RANGE", "Dava dışı kusur oranı 0–100 arasında olmalıdır.");
  }

  const own = draft.claimantOwnFault;
  if (own && typeof own === "object") {
    if (!own.claimantId || !(draft.beneficiaries ?? []).some((b) => b.id === own.claimantId)) {
      pushError(errors, "claimantOwnFault", "REQUIRED", "Kusurlu hak sahibini seçin.");
    }
    if (typeof own.rate !== "number" || Number.isNaN(own.rate)) {
      pushError(errors, "claimantOwnFault", "INVALID_NUMBER", "Hak sahibinin kusur oranı sayı olmalıdır.");
    } else if (!isInRange(own.rate, 0, 100)) {
      pushError(errors, "claimantOwnFault", "OUT_OF_RANGE", "Hak sahibinin kusur oranı 0 ile 100 arasında olmalıdır.");
    }
  }

  const sum = trafficDeathFaultSum(
    typeof deceasedFault === "number" && !Number.isNaN(deceasedFault) ? deceasedFault : 0,
    parties,
    typeof external === "number" && !Number.isNaN(external) ? external : 0,
    resolveClaimantOwnFault(draft)?.rate ?? 0
  );
  if (!isTrafficDeathFaultSumComplete(sum)) {
    pushWarning(
      warnings,
      "liability",
      "FAULT_SUM_NOT_100",
      `Kusur oranları toplamı %${sum.toFixed(0)}. Toplam %100 olmalıdır (otomatik düzeltilmez).`
    );
  }
}

export function isTrafficDeathLiabilityComplete(draft: TrafficDeathDraft): boolean {
  const deceasedFault = draft.deceasedFaultRate ?? 0;
  const parties = coerceResponsibleParties(draft.responsibleParties);
  const external = draft.externalFaultRate ?? 0;
  if (typeof deceasedFault !== "number" || Number.isNaN(deceasedFault) || !isInRange(deceasedFault, 0, 100)) {
    return false;
  }
  if (typeof external !== "number" || Number.isNaN(external) || !isInRange(external, 0, 100)) {
    return false;
  }
  for (const party of parties) {
    if (typeof party.faultRatio !== "number" || Number.isNaN(party.faultRatio) || !isInRange(party.faultRatio, 0, 100)) {
      return false;
    }
  }
  return isTrafficDeathFaultSumComplete(
    trafficDeathFaultSum(deceasedFault, parties, external, resolveClaimantOwnFault(draft)?.rate ?? 0)
  );
}

/** Pay motoru kusur toplamına bağlı değildir; eksik kusur adımı hesaplamayı engellemez. */
/**
 * Pay oranlarını yalnızca ilk adımların (müteveffa, gelir, hak sahipleri) hataları engeller.
 * Sonraki adımlardaki eksikler (kusur, sigorta ödemeleri, giderler…) pay oranlarını etkilemez.
 */
const SUPPORT_PERIOD_FIELDS = [
  "schemaVersion",
  "calculationType",
  "common",
  "deceased",
  "employmentStatus",
  "accidentIncome",
  "nonWorkingSelectedIncome",
  "incomePeriods",
  "beneficiaries",
  "supportRelations",
];

export function blocksTrafficDeathSupportPeriods(result: CalculationValidateResponse): boolean {
  const blockingMissing = result.missingSections.filter((section) => section === "deceased" || section === "beneficiaries");
  const blockingErrors = result.errors.filter((issue) =>
    SUPPORT_PERIOD_FIELDS.some((p) => issue.field === p || issue.field.startsWith(`${p}.`) || issue.field.startsWith(`${p}[`))
  );
  return blockingMissing.length > 0 || blockingErrors.length > 0;
}

export function validateTrafficDeathDraft(input: unknown): CalculationValidateResponse {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!isObject(input) || (input.calculationType !== "TRAFFIC_DEATH" && input.calculationType !== "WORK_DEATH" && input.calculationType !== "SGK_RECOURSE_DEATH" && input.calculationType !== "GUARANTEE_FUND_DEATH" && input.calculationType !== "GUARANTEE_RECOURSE_DEATH" && input.calculationType !== "MALPRACTICE_DEATH")) {
    return {
      valid: false,
      schemaVersion: CALCULATION_SCHEMA_VERSION,
      errors: [{ field: "calculationType", code: "INVALID_TYPE", message: "Geçersiz trafik ölüm taslağı." }],
      warnings: [],
      completedSections: [],
      missingSections: ["deceased", "beneficiaries", "liability"],
      message: "Geçersiz trafik ölüm taslağı.",
    };
  }
  if (input.schemaVersion !== CALCULATION_SCHEMA_VERSION) {
    pushError(errors, "schemaVersion", "UNSUPPORTED_SCHEMA", "Dosya eski bir sürümle oluşturulmuş. Sayfayı yenileyip tekrar deneyin.");
  }

  const draft = input as unknown as TrafficDeathDraft;
  const common = draft.common ?? ({} as TrafficDeathDraft["common"]);
  const deceased = draft.deceased ?? ({} as TrafficDeathDraft["deceased"]);

  validateCommonDates(
    errors,
    common.eventDate,
    common.calculationDate,
    deceased.birthDate,
    deceased.deathDate
  );

  if (!deceased.deathDate) {
    pushError(errors, "deceased.deathDate", "REQUIRED", "Ölüm tarihi zorunludur.");
  }
  if (deceased.gender !== "male" && deceased.gender !== "female") {
    pushError(errors, "deceased.gender", "INVALID_ENUM", "Cinsiyet zorunludur.");
  }

  if (draft.employmentStatus !== "WORKING" && draft.employmentStatus !== "NOT_WORKING") {
    pushError(errors, "employmentStatus", "REQUIRED", "Çalışma durumu seçilmelidir.");
  } else if (!usesLegacyNonWorkingIncome(draft)) {
    // Çalışsın ya da çalışmasın gelir aynı gelir bölümüyle girilir.
    validateAccidentIncome(errors, warnings, draft.accidentIncome, common.eventDate);
  } else {
    const selected = draft.nonWorkingSelectedIncome;
    if (selected == null || typeof selected !== "number" || Number.isNaN(selected) || selected <= 0) {
      pushError(
        errors,
        "nonWorkingSelectedIncome",
        "REQUIRED",
        "Esas alınacak gelir girilmelidir."
      );
    } else if (selected < 0) {
      pushError(errors, "nonWorkingSelectedIncome", "NEGATIVE_AMOUNT", "Esas alınacak gelir negatif olamaz.");
    }
    if (isValidIsoDateOnly(common.eventDate) && getNetMinWageForDate(common.eventDate) == null) {
      pushError(
        errors,
        "common.eventDate",
        "MIN_WAGE_PERIOD_MISSING",
        `${common.eventDate} tarihi için tanımlı net asgari ücret dönemi bulunamadı.`
      );
    }
  }

  validateTrafficDeathFaultRates(errors, warnings, draft);

  const educationEnd = draft.educationExpenseDeduction?.educationEndDate?.trim() ?? "";
  if (!educationEnd && isSchoolEducationLevel(draft.deceasedFamilyInfo?.educationStatus)) {
    pushError(
      errors,
      "deceased.educationEndDate",
      "REQUIRED",
      "Müteveffa okula gidiyorsa öğrenimin bitirileceği tarih girilmelidir."
    );
  }
  if (educationEnd && isSchoolEducationLevel(draft.deceasedFamilyInfo?.educationStatus)) {
    if (!isValidIsoDateOnly(educationEnd)) {
      pushError(
        errors,
        "deceased.educationEndDate",
        "INVALID_DATE",
        "Öğrenimin bitirileceği tarih geçersiz."
      );
    } else if (isValidIsoDateOnly(common.eventDate) && educationEnd < common.eventDate) {
      pushError(
        errors,
        "deceased.educationEndDate",
        "INVALID_DATE_ORDER",
        "Öğrenimin bitirileceği tarih kaza tarihinden önce olamaz."
      );
    }
  }

  const beneficiaries = draft.beneficiaries ?? [];
  const { plaintiff: plaintiffCount } = countBeneficiariesByClaimantStatus(beneficiaries);
  if (plaintiffCount === 0) {
    pushError(errors, "beneficiaries", "REQUIRED", "En az bir davacı hak sahibi zorunludur.");
  }
  for (let i = 0; i < beneficiaries.length; i++) {
    const b = beneficiaries[i]!;
    if (!b.fullName?.trim()) {
      pushError(errors, `beneficiaries[${i}].fullName`, "REQUIRED", "Hak sahibi adı zorunludur.");
    }
    if (!isValidIsoDateOnly(b.birthDate)) {
      pushError(errors, `beneficiaries[${i}].birthDate`, "INVALID_DATE", "Hak sahibi doğum tarihi geçersiz.");
    }
    const died = b.deathDate?.trim();
    if (died) {
      if (!isValidIsoDateOnly(died)) {
        pushError(errors, `beneficiaries[${i}].deathDate`, "INVALID_DATE", "Vefat tarihi geçersiz.");
      } else if (common.eventDate && isValidIsoDateOnly(common.eventDate) && died <= common.eventDate) {
        pushError(errors, `beneficiaries[${i}].deathDate`, "INVALID_DATE", "Vefat tarihi kaza tarihinden sonra olmalıdır. Kazadan önce vefat eden kişi hak sahibi olarak girilmez.");
      }
    }
    if (b.relation === "child" && b.marriedAfterEvent === true) {
      const married = b.marriageDate?.trim();
      if (!married) {
        pushError(errors, `beneficiaries[${i}].marriageDate`, "REQUIRED", "Evlenme tarihini girin.");
      } else if (!isValidIsoDateOnly(married)) {
        pushError(errors, `beneficiaries[${i}].marriageDate`, "INVALID_DATE", "Evlenme tarihi geçersiz.");
      } else if (common.eventDate && isValidIsoDateOnly(common.eventDate) && married <= common.eventDate) {
        pushError(errors, `beneficiaries[${i}].marriageDate`, "INVALID_DATE", "Evlenme tarihi kaza tarihinden sonra olmalıdır.");
      }
    }
  }

  for (let i = 0; i < (draft.supportRelations ?? []).length; i++) {
    const s = draft.supportRelations![i]!;
    if (s.startDate && s.endDate && isValidIsoDateOnly(s.startDate) && isValidIsoDateOnly(s.endDate)) {
      if (parseIsoDate(s.startDate) > parseIsoDate(s.endDate)) {
        pushError(
          errors,
          `supportRelations[${i}].startDate`,
          "INVALID_DATE_RANGE",
          "Destek başlangıcı bitişten sonra olamaz."
        );
      }
    }
  }

  const deathExp = draft.deathExpenses;
  if (deathExp) {
    for (const [key, val] of [
      ["funeralCost", deathExp.funeralCost],
      ["transportCost", deathExp.transportCost],
      ["preDeathTreatment", deathExp.preDeathTreatment],
    ] as const) {
      if (typeof val === "number" && val < 0) {
        pushError(errors, `deathExpenses.${key}`, "NEGATIVE_AMOUNT", "Gider tutarı negatif olamaz.");
      }
    }
    validateNonNegativeAmounts(errors, deathExp.otherExpenses ?? [], "deathExpenses.otherExpenses");
    const aid = deathExp.funeralAid;
    if (typeof aid?.amount === "number" && aid.amount < 0) {
      pushError(errors, "deathExpenses.funeralAid.amount", "NEGATIVE_AMOUNT", "Cenaze ödeneği negatif olamaz.");
    }
    if ((aid?.amount ?? 0) > 0 && aid?.mode === "MANUAL" && !aid.faultApplied) {
      const r = aid.manualRate;
      if (typeof r !== "number" || !Number.isFinite(r) || r < 0 || r > 100) {
        pushError(errors, "deathExpenses.funeralAid.manualRate", "INVALID", "Cenaze ödeneği için 0 ile 100 arasında bir oran girin.");
      }
    }
  }
  validateNonNegativeAmounts(errors, draft.priorPayments ?? [], "priorPayments");
  validateCapitalValueDocuments(errors, draft.sosyalYardimOdenekleri, "sosyalYardimOdenekleri");
  validateCapitalValueDocuments(errors, draft.capitalValueDocuments);
  if (draft.calculationType === "SGK_RECOURSE_DEATH") {
    validateSgkRecourseBlock(
      draft.sgkRecourse,
      {
        death: true,
        parties: (draft.responsibleParties ?? []).map((p) => ({ id: p.id, name: RESPONSIBLE_NAME[p.type] ?? p.type, type: p.type, faultRate: p.faultRatio })),
        externalFaultRate: draft.externalFaultRate ?? 0,
      },
      (field, code, message) => pushError(errors, field, code, message)
    );
  }
  if (draft.calculationType === "GUARANTEE_RECOURSE_DEATH") {
    validateGuaranteeRecourseBlock(
      draft.guaranteeRecourse,
      true,
      new Set([...(draft.beneficiaries ?? []).map((b) => b.id), "EXPENSES"]),
      (field, message) => pushError(errors, field, "INVALID", message)
    );
  }
  validatePsdSettings(errors, {
    calculationType: draft.calculationType,
    psdTotal: docsNeedingFault(draft.capitalValueDocuments),
    parties: (draft.responsibleParties ?? []).map((p) => ({ id: p.id, name: RESPONSIBLE_NAME[p.type] ?? p.type, type: p.type, faultRate: p.faultRatio })),
    externalFaultRate: draft.externalFaultRate ?? 0,
    settings: draft.psdSettings,
  });
  (draft.capitalValueDocuments ?? []).forEach((d, i) => {
    if ((d.amount ?? 0) > 0 && !d.beneficiaryId?.trim() && (draft.beneficiaries ?? []).length > 0) {
      pushWarning(
        warnings,
        `capitalValueDocuments[${i}].beneficiaryId`,
        "PSD_BENEFICIARY_MISSING",
        "Peşin sermaye değerinin bağlandığı hak sahibi seçilmemiş; seçilmezse toplam zarardan düşülür."
      );
    }
  });
  validateInsurancePayments(
    errors,
    warnings,
    draft.zmtsPayments ?? [],
    "zmtsPayments",
    "COMPULSORY_TRAFFIC_INSURER",
    []
  );
  validateInsurancePayments(errors, warnings, draft.cascoPayments ?? [], "cascoPayments", "CASCO_INSURER", []);
  validateInsurancePayments(errors, warnings, draft.workInsurerPayments ?? [], "workInsurerPayments", "WORK_ACCIDENT_INSURER", []);
  validateDeathZmtsClaimants(errors, draft);
  if (draft.passivePhaseAge !== undefined && draft.passivePhaseAge !== null) {
    const age = draft.passivePhaseAge as unknown;
    if (typeof age !== "number" || !Number.isInteger(age) || age < 1 || age > 99) {
      pushError(errors, "passivePhaseAge", "OUT_OF_RANGE", "Pasif dönem başlangıç yaşı 1–99 arasında tam sayı olmalıdır.");
    }
  }

  const childCount = draft.marriageProbabilityDeduction?.under18ChildCount;
  if (
    childCount != null &&
    (typeof childCount !== "number" ||
      !Number.isFinite(childCount) ||
      childCount < 0 ||
      childCount > 20 ||
      Math.floor(childCount) !== childCount)
  ) {
    pushError(
      errors,
      "marriageProbabilityDeduction.under18ChildCount",
      "INVALID_CHILD_COUNT",
      "18 yaş altı çocuk sayısı 0 ile 20 arasında tam sayı olmalıdır."
    );
  }
  const spouse = (draft.beneficiaries ?? []).find((b) => b.relation === "spouse");
  if (spouse && spouse.gender !== "female" && spouse.gender !== "male") {
    pushWarning(
      warnings,
      "marriageProbabilityDeduction.spouseGender",
      "MISSING_GENDER",
      "Eşin cinsiyeti hak sahipleri adımında seçilmelidir."
    );
  }

  const completed: string[] = [];
  const missing: string[] = [];
  const req: [string, string[], () => boolean][] = [
    [
      "deceased",
      ["deceased", "person", "common", "incomePeriods", "employmentStatus", "accidentIncome", "nonWorkingSelectedIncome"],
      () =>
        Boolean(
          common.eventDate &&
            common.calculationDate &&
            deceased.birthDate &&
            deceased.deathDate &&
            deceased.gender &&
            isTrafficDeathIncomeSectionComplete(draft) &&
            resolveTrafficDeathEffectiveNetIncome(draft) != null
        ),
    ],
    ["beneficiaries", ["beneficiaries"], () => plaintiffCount > 0],
    ["supportRelations", ["supportRelations"], () => true],
    [
      "liability",
      ["liability", "deceasedFaultRate", "responsibleParties", "externalFaultRate", "claimantOwnFault"],
      () => isTrafficDeathLiabilityComplete(draft),
    ],
    ["marriageProbabilityDeduction", ["marriageProbabilityDeduction"], () => true],
    ["educationExpenseDeduction", ["educationExpenseDeduction"], () => true],
    ["deathExpenses", ["deathExpenses"], () => true],
    [
      "priorPayments",
      ["priorPayments", "capitalValueDocuments", "psdSettings", "sosyalYardimOdenekleri", "zmtsPayments", "cascoPayments", "workInsurerPayments"],
      () => true,
    ],
    ...(draft.calculationType === "SGK_RECOURSE_DEATH" ? ([["sgkRecourse", ["sgkRecourse"], () => true]] as typeof req) : []),
    ...(draft.calculationType === "GUARANTEE_RECOURSE_DEATH" ? ([["guaranteeRecourse", ["guaranteeRecourse"], () => true]] as typeof req) : []),
  ];

  for (const [section, prefixes, hasData] of req) {
    const ok = sectionOk(errors, prefixes) && hasData();
    if (ok) completed.push(section);
    else if (["deceased", "beneficiaries", "liability"].includes(section)) {
      missing.push(section);
    }
  }

  const valid = errors.length === 0 && missing.length === 0;
  return {
    valid,
    schemaVersion: CALCULATION_SCHEMA_VERSION,
    errors,
    warnings,
    completedSections: completed,
    missingSections: missing,
    message: valid
      ? "Veriler hesaplamaya hazırlanmıştır."
      : "Veri doğrulaması başarısız. Eksik veya hatalı alanları düzeltin.",
  };
}
