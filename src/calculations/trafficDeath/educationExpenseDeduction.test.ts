import { describe, expect, it } from "vitest";
import { actuarialDays360Inclusive } from "../trafficInjury/dayCount360.js";
import { buildFuturePeriods } from "../trafficInjury/buildFuturePeriods.js";
import { discountRawForKn, knRawForPeriod } from "../trafficInjury/knFormat.js";
import { dailyFromMonthly, roundMoney } from "../trafficInjury/money.js";
import { addDaysIso } from "../trafficInjury/dateUtils.js";
import { getNetMinWageForDate } from "../../data/netMinWage.js";
import type { TrafficDeathDraft } from "../types.js";
import {
  calculateEducationExpenseDeduction,
  EDUCATION_REARING_SHARE_RATE,
  splitEducationExpenseWagePeriods,
} from "./educationExpenseDeduction.js";

function baseDraft(overrides: Partial<TrafficDeathDraft> = {}): TrafficDeathDraft {
  return {
    schemaVersion: 1,
    calculationType: "TRAFFIC_DEATH",
    common: {
      eventDate: "2015-12-04",
      calculationDate: "2026-09-28",
      reportDate: "2026-09-28",
      currency: "TRY",
    },
    employmentStatus: "WORKING",
    deceased: {
      fullName: "Hasan Tutkun",
      birthDate: "2000-01-01",
      deathDate: "2015-12-04",
      gender: "male",
      educationStatus: "high",
    },
    accidentIncome: { incomeMode: "minWage", fixedAmount: null, averageSources: [] },
    nonWorkingSelectedIncome: null,
    incomePeriods: [],
    beneficiaries: [
      {
        id: "emine",
        fullName: "Emine Tutkun",
        relation: "spouse",
        birthDate: "1980-01-01",
        gender: "female",
        claimantStatus: "PLAINTIFF",
      },
      {
        id: "bilal",
        fullName: "Bilal Tutkun",
        relation: "child",
        birthDate: "2005-01-01",
        gender: "male",
        claimantStatus: "PLAINTIFF",
      },
      {
        id: "kadriye",
        fullName: "Kadriye Tutkun",
        relation: "mother",
        birthDate: "1955-01-01",
        gender: "female",
        claimantStatus: "OUT_OF_CASE",
      },
      {
        id: "kadir",
        fullName: "Kadir Tutkun",
        relation: "father",
        birthDate: "1950-01-01",
        gender: "male",
        claimantStatus: "OUT_OF_CASE",
      },
    ],
    supportRelations: [],
    liability: { faultRate: 0 },
    deathExpenses: {
      preDeathTreatment: 0,
      funeralCost: 0,
      transportCost: 0,
      otherExpenses: [],
    },
    priorPayments: [],
    insurance: {},
    educationExpenseDeduction: {
      notes: "",
      educationEndDate: "2019-08-31",
    },
    ...overrides,
  } as TrafficDeathDraft;
}

describe("educationExpenseDeduction", () => {
  it("uses actuarial 30/360: full year = 360; Dec 4–31 = project inclusive day count", () => {
    expect(actuarialDays360Inclusive("2016-01-01", "2016-12-31")).toBe(360);
    expect(actuarialDays360Inclusive("2015-12-04", "2015-12-31")).toBe(27);
    expect(actuarialDays360Inclusive("2019-01-01", "2019-08-31")).toBe(240);
  });

  it("splits periods on net min-wage boundaries", () => {
    const segs = splitEducationExpenseWagePeriods("2015-12-04", "2019-08-31");
    expect(segs.map((s) => [s.startDate, s.endDate, s.netMinWage])).toEqual([
      ["2015-12-04", "2015-12-31", 1000.54],
      ["2016-01-01", "2016-12-31", 1300.99],
      ["2017-01-01", "2017-12-31", 1404.06],
      ["2018-01-01", "2018-12-31", 1603.12],
      ["2019-01-01", "2019-08-31", 2020.9],
    ]);
  });

  it("past-only when education ends on/before calculation date (reference formulas)", () => {
    const draft = baseDraft();
    const result = calculateEducationExpenseDeduction(draft);
    expect(result?.status).toBe("READY");
    expect(result?.shareRate).toBe(EDUCATION_REARING_SHARE_RATE);
    expect(result?.futurePeriods).toHaveLength(0);
    expect(result?.fatherFutureTotal).toBe(0);
    expect(result?.father?.claimantName).toBe("Kadir Tutkun");
    expect(result?.mother?.claimantName).toBe("Kadriye Tutkun");

    const p0 = result!.pastPeriods[0]!;
    expect(p0.netMinWage).toBe(1000.54);
    expect(p0.dailyWage).toBe(dailyFromMonthly(1000.54));
    expect(p0.dailyWage).toBe(33.35);
    expect(p0.dayCount).toBe(27);
    expect(p0.periodExpense).toBe(roundMoney(33.35 * 27));
    expect(p0.fatherRearingExpense).toBe(roundMoney(p0.periodExpense * 0.05));
    expect(p0.motherRearingExpense).toBe(p0.fatherRearingExpense);

    const p2016 = result!.pastPeriods[1]!;
    expect(p2016.netMinWage).toBe(1300.99);
    expect(p2016.dailyWage).toBe(43.37);
    expect(p2016.dayCount).toBe(360);
    expect(p2016.periodExpense).toBe(15613.2);
    expect(p2016.fatherRearingExpense).toBe(780.66);

    const p2017 = result!.pastPeriods[2]!;
    expect(p2017.dailyWage).toBe(46.8);
    expect(p2017.periodExpense).toBe(16848);
    expect(p2017.fatherRearingExpense).toBe(842.4);

    const p2018 = result!.pastPeriods[3]!;
    expect(p2018.dailyWage).toBe(53.44);
    expect(p2018.periodExpense).toBe(19238.4);
    expect(p2018.fatherRearingExpense).toBe(961.92);

    const p2019 = result!.pastPeriods[4]!;
    expect(p2019.netMinWage).toBe(2020.9);
    expect(p2019.dailyWage).toBe(67.36);
    expect(p2019.dayCount).toBe(240);
    expect(p2019.periodExpense).toBe(roundMoney(67.36 * 240));
    expect(p2019.fatherRearingExpense).toBe(roundMoney(p2019.periodExpense * 0.05));

    expect(result!.fatherTotal).toBe(result!.motherTotal);
    expect(result!.fatherTotal).toBe(result!.fatherPastTotal);
    expect(result!.fatherPastTotal).toBe(
      roundMoney(result!.pastPeriods.reduce((s, p) => s + p.fatherRearingExpense, 0))
    );
  });

  it("caps last past row at calculationDate (not year-end) and continues with KN future to education end", () => {
    const draft = baseDraft({
      common: {
        eventDate: "2021-02-19",
        calculationDate: "2026-09-30",
        reportDate: "2026-09-30",
        currency: "TRY",
      },
      educationExpenseDeduction: { notes: "", educationEndDate: "2039-06-15" },
    });
    const result = calculateEducationExpenseDeduction(draft);
    expect(result?.status).toBe("READY");
    expect(result?.calculationDate).toBe("2026-09-30");

    const lastPast = result!.pastPeriods[result!.pastPeriods.length - 1]!;
    expect(lastPast.startDate).toBe("2026-01-01");
    expect(lastPast.endDate).toBe("2026-09-30");
    expect(lastPast.endDate).not.toBe("2026-12-31");

    expect(result!.futurePeriods.length).toBeGreaterThan(0);
    expect(result!.futurePeriods[0]!.startDate).toBe(addDaysIso("2026-09-30", 1));
    expect(result!.futurePeriods[0]!.startDate).toBe("2026-10-01");
    const lastFuture = result!.futurePeriods[result!.futurePeriods.length - 1]!;
    expect(lastFuture.endDate).toBe("2039-06-15");

    const baseWage = getNetMinWageForDate("2026-09-30")!;
    expect(result!.futureBaseNetMinWage).toBe(baseWage);
    expect(result!.futurePeriods.every((p) => p.netMinWage === baseWage)).toBe(true);

    // Aynı KN motoru: buildFuturePeriods + knRawForPeriod / discountRawForKn
    const expectedSegs = buildFuturePeriods("2026-09-30", "2039-06-15", null);
    expect(result!.futurePeriods.map((p) => [p.startDate, p.endDate, p.periodIndex])).toEqual(
      expectedSegs.map((s) => [s.startDate, s.endDate, s.periodIndex])
    );

    const daily = dailyFromMonthly(baseWage);
    const first = result!.futurePeriods[0]!;
    const kn = knRawForPeriod(first.periodIndex);
    expect(first.kn).toBe(kn);
    expect(first.discountFactor).toBe(discountRawForKn(kn));
    expect(first.increasedExpense).toBe(roundMoney(daily * first.dayCount * kn));
    expect(first.discountedExpense).toBe(roundMoney(first.increasedExpense / kn));
    expect(first.fatherRearingExpense).toBe(
      roundMoney(first.discountedExpense * EDUCATION_REARING_SHARE_RATE)
    );
    expect(first.motherRearingExpense).toBe(first.fatherRearingExpense);

    expect(result!.fatherTotal).toBe(
      roundMoney(result!.fatherPastTotal + result!.fatherFutureTotal)
    );
    expect(result!.motherTotal).toBe(
      roundMoney(result!.motherPastTotal + result!.motherFutureTotal)
    );
    expect(result!.fatherTotal).toBe(result!.motherTotal);
  });

  it("rejects end date before accident date", () => {
    const result = calculateEducationExpenseDeduction(
      baseDraft({
        educationExpenseDeduction: { notes: "", educationEndDate: "2015-12-01" },
      })
    );
    expect(result?.status).toBe("INVALID_RANGE");
    expect(result?.pastPeriods).toHaveLength(0);
    expect(result?.futurePeriods).toHaveLength(0);
  });

  it("does not invent parents when mother/father missing", () => {
    const result = calculateEducationExpenseDeduction(
      baseDraft({
        beneficiaries: [
          {
            id: "emine",
            fullName: "Emine Tutkun",
            relation: "spouse",
            birthDate: "1980-01-01",
            gender: "female",
            claimantStatus: "PLAINTIFF",
          },
        ],
      })
    );
    expect(result?.status).toBe("NO_PARENTS");
  });

  it("keeps OUT_OF_CASE parents in the rearing calculation", () => {
    const result = calculateEducationExpenseDeduction(baseDraft());
    expect(result?.father?.claimantId).toBe("kadir");
    expect(result?.mother?.claimantId).toBe("kadriye");
    expect(result?.pastPeriods.length).toBeGreaterThan(0);
  });

  it("does not use accidentIncome / employment wage", () => {
    const withFixed = calculateEducationExpenseDeduction(
      baseDraft({
        accidentIncome: { incomeMode: "fixed", fixedAmount: 999_999, averageSources: [] },
      })
    );
    const withMin = calculateEducationExpenseDeduction(baseDraft());
    expect(withFixed?.pastPeriods.map((p) => p.netMinWage)).toEqual(
      withMin?.pastPeriods.map((p) => p.netMinWage)
    );
    expect(withFixed?.fatherTotal).toBe(withMin?.fatherTotal);
  });
});
